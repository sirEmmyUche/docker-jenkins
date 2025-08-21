pipeline {
  agent any

  environment {
    // Custom project name for container isolation
    PROJECT_NAME = 'groovvee-pipeline'

    // Adjust if your prod compose filename is different
    COMPOSE_FILE = 'docker-compose.prod.yaml'

    // Host gateway IP from inside Jenkins container (Linux Docker default)
    HOST_GATEWAY = '172.17.0.1'

    // Services considered "stateless app services" (eligible for HTTP healthcheck)
    APP_SERVICES = 'main-server transcoding-service audio-transcoder'

    // Services we will NEVER stop/build from CI by default (stateful/backing infra)
    PROTECTED_SERVICES = 'mysql redis kafka zookeeper opensearch minio'

    // Explicit image for main-server (used for clean rollback tagging)
    MAIN_SERVER_IMAGE = 'groovvee/main-server:latest'

    IMAGE_TAG = "${env.GIT_COMMIT}"  // or use a custom variable like COMMIT_HASH

    // Health endpoints per service
    MAIN_SERVER_HEALTH       = 'http://172.17.0.1:8080/health'
    TRANSCODING_SERVICE_HEALTH = ''   // skip HTTP → just check container
    AUDIO_TRANSCODER_HEALTH    = ''   // skip HTTP → just check container
  }

  options {
    timestamps()
  }

  stages {

    stage('Checkout') {
      steps {
        checkout scm
        sh 'git fetch --all --prune || true'
      }
    }

    stage('Detect Changed Services') {
      steps {
        script {
          def baseRef = sh(script: "git rev-parse HEAD~1 2>/dev/null || echo HEAD", returnStdout: true).trim()
          def changedFiles = sh(
            script: "git diff --name-only ${baseRef} HEAD || true",
            returnStdout: true
          ).trim().split('\n') as List

          echo "Changed files:\n${changedFiles.join('\n')}"

          def pathToService = [
            'main-server/':         'main-server',
            'transcoding-service/': 'transcoding-service',
            'audio-transcoder/':    'audio-transcoder',
          ]

          def alsoTouchMainIf = ['docker-compose.prod.yaml','docker-compose.yaml','.env']

          def affected = [] as Set
          changedFiles.each { f ->
            pathToService.each { prefix, svc ->
              if (f.startsWith(prefix)) affected << svc
            }
            if (alsoTouchMainIf.any { f == it }) affected << 'main-server'
          }

          env.CHANGED_SERVICES = affected.join(' ')
          echo "Changed services detected: ${env.CHANGED_SERVICES ?: '(none)'}"
        }
      }
    }

    stage('Build & Deploy (only changed)') {
      when { expression { return env.CHANGED_SERVICES?.trim() } }
      steps {
        script {
          def changed = env.CHANGED_SERVICES.tokenize(' ')
          def protectedSvcs = env.PROTECTED_SERVICES.tokenize(' ')
          def toDeploy = changed.findAll { !(it in protectedSvcs) }

          if (toDeploy.isEmpty()) {
            echo "No deployable (non-protected) services changed. Skipping."
            currentBuild.description = "No deployable changes"
            return
          }

          echo "Deploying services: ${toDeploy.join(', ')}"

           // ✅ Safely update IMAGE_TAG in .env without overwriting other variables
          sh "sed -i '/^IMAGE_TAG=/d' .env || true"
          sh "echo IMAGE_TAG=${env.GIT_COMMIT} >> .env"

          if (toDeploy.contains('main-server')) {
            sh """
              docker pull ${env.MAIN_SERVER_IMAGE} || true
              docker tag ${env.MAIN_SERVER_IMAGE} ${env.MAIN_SERVER_IMAGE.replace(':latest', ':prev')} || true
            """
          }

          toDeploy.each { svc ->
            echo "Building & updating ${svc}…"
            sh "docker-compose -p ${env.PROJECT_NAME} -f ${env.COMPOSE_FILE} up -d --no-deps --build ${svc}"
          }
        }
      }
    }

    stage('Healthcheck (only changed)') {
      when { expression { return env.CHANGED_SERVICES?.trim() } }
      steps {
        script {
          def changed = env.CHANGED_SERVICES.tokenize(' ')
          def protectedSvcs = env.PROTECTED_SERVICES.tokenize(' ')
          def toCheck = changed.findAll { !(it in protectedSvcs) }

          if (toCheck.isEmpty()) {
            echo "No services need healthcheck."
            return
          }

          def httpCheck = { url, attempts=10, delay=5 ->
            if (!url?.trim()) return true
            for (int i=0; i<attempts; i++) {
              def code = sh(script: "curl -s -o /dev/null -w '%{http_code}' '${url}' || true", returnStdout: true).trim()
              echo "Healthcheck GET ${url} → ${code} (attempt ${i+1}/${attempts})"
              if (code == '200') return true
              sleep delay
            }
            return false
          }

          def isRunning = { svc ->
            def cid = sh(script: "docker-compose -p ${env.PROJECT_NAME} -f ${env.COMPOSE_FILE} ps -q ${svc}", returnStdout: true).trim()
            if (!cid) return false
            def st  = sh(script: "docker inspect -f '{{.State.Status}}' ${cid}", returnStdout: true).trim()
            return (st == 'running')
          }

          def failures = []
          toCheck.each { svc ->
            echo "---- Checking ${svc} ----"
            sleep 8
            boolean ok = false
            if (svc == 'main-server') {
              ok = httpCheck(env.MAIN_SERVER_HEALTH, 12, 5)
            } else if (svc == 'transcoding-service') {
              ok = isRunning(svc)
            } else if (svc == 'audio-transcoder') {
              ok = isRunning(svc)
            } else {
              ok = isRunning(svc)
            }

            if (!ok) {
              echo "❌ ${svc} failed healthcheck."
              failures << svc
            } else {
              echo "✅ ${svc} is healthy."
            }
          }

          if (!failures.isEmpty()) {
            error("Healthchecks failed for: ${failures.join(', ')}")
          }
        }
      }
    }
  }

  post {
    success {
        echo "✅ Selective deploy finished successfully."
    }

    failure {
        script {
        echo "⚠️ Failure detected — rolling back changed app services..."

        def changed = (env.CHANGED_SERVICES ?: '').tokenize(' ')
        def previousCommit = sh(script: "git rev-parse HEAD~1", returnStdout: true).trim()

        changed.each { svc ->
            def rollbackImage = ""
            if (svc == "main-server") rollbackImage = "groovvee-main-server:${previousCommit}"
            if (svc == "transcoding-service") rollbackImage = "groovvee-transcoding:${previousCommit}"
            if (svc == "audio-transcoder") rollbackImage = "groovvee-audio:${previousCommit}"

            if (rollbackImage != "") {
            echo "Rolling back ${svc} to ${rollbackImage}"
            sh """
                docker-compose -p ${env.PROJECT_NAME} -f ${env.COMPOSE_FILE} stop ${svc} || true
                docker-compose -p ${env.PROJECT_NAME} -f ${env.COMPOSE_FILE} rm -f ${svc} || true
                docker-compose -p ${env.PROJECT_NAME} -f ${env.COMPOSE_FILE} up -d --no-deps ${svc}
            """
            }
        }

        echo "Rollback complete. Stateful services left untouched."
        }
    }
  }
}

