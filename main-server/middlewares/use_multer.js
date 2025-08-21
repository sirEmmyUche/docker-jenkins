const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const path = require('path');
const {CustomError} = require('../libraries/custom_errors')
const fs = require('fs');



const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let destinationFolder;
    switch (file.fieldname) {
      case 'short_video':
        destinationFolder = 'public/uploads/temp/short_video';
        break;
      case 'video':
        destinationFolder = 'public/uploads/temp/video';
        break;
      case 'profile_pics':
        destinationFolder = 'public/assets/profile_pics';
        break;
      case 'audio':
        destinationFolder = 'public/uploads/temp/audio';
        break;
      default:
        cb(new CustomError({ name: 'Multer', message: 'Invalid file fieldname' }));
        return;
    }

    // Create directory if it doesn't exist
    if (!fs.existsSync(destinationFolder)) {
      fs.mkdirSync(destinationFolder, { recursive: true });
    }

    cb(null, destinationFolder);
  },

  filename: (req, file, cb) => {
    
    const uuid = uuidv4();
    req.generated_uuid = uuid;
    const extension = path.extname(file.originalname);

    if(file.fieldname === "short_video"){
      cb(null, `${uuid}${extension}`);
    }
    if(file.fieldname === "video"){
      cb(null, `${uuid}${extension}`);
    }
    if(file.fieldname === "profile_pics"){
      cb(null, `${uuid}${extension}`);
    }
    if(file.fieldname === "audio"){
      cb(null, `${uuid}${extension}`);
    }
  },
  
});


// const storage = multer.diskStorage({
//   destination: (req, file, cb) => {
//     let destinationFolder;

//     switch (file.fieldname) {
//       case 'short_video':
//         destinationFolder = 'public/uploads/temp/short_video';
//         break;
//       case 'video':
//         destinationFolder = 'public/uploads/temp/video';
//         break;
//       case 'profile_pics':
//         destinationFolder = 'public/assets/profile_pics';
//         break;
//       case 'audio':
//         destinationFolder = 'public/uploads/temp/audio';
//         break;
//       default:
//         cb(new CustomError({
//           name:'Multer',
//           message:'Invalid file fieldname'
//         }));
//         return;
//     }

//     cb(null, destinationFolder);
//   },
//   filename: (req, file, cb) => {

//     const uuid = uuidv4();
//     req.generated_uuid = uuid;

    
//     const extension = path.extname(file.originalname);
//     if(file.fieldname === "short_video"){
//       cb(null, `${uuid}${extension}`);
//     }
//     if(file.fieldname === "video"){
//       cb(null, `${uuid}${extension}`);
//     }
//     if(file.fieldname === "profile_pics"){
//       cb(null, `${uuid}${extension}`);
//     }
//     if(file.fieldname === "audio"){
//       cb(null, `${uuid}${extension}`);
//     }
//   },
// });


const upload = multer({storage });
const fileUpload = upload.fields([
  {name:"short_video", maxCount: 1},
  {name:"video", maxCount:1},
  {name:"audio", maxCount:1},
  {name:"profile_pics", maxCount: 1}]);
 
  module.exports = {fileUpload,}


