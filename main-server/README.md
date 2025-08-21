# groovvee-api-server

## Introduction
Groovvee is an entertainment hub you have been waiting for, bringing video streaming, music, podcast, social network, and ecommerce in one place.

## Getting Started Guide

An application has to be registered before it can access Groovvee APIs. After registering the application you will be given a client ID and client secret to access the Groovvee APIs.
<br><br>Before you start consuming the Groovvee API as a developer, these are things you need to know:
<br>
- The API has a rate and usage limit.
- Calling OAuth v2 endpoints required client ID and client secret to be provided. For testing and development you can use this client ID and secret: `01H1SYW6S9PTX77M7MP1D3AS8Q` and `9d555776dc80128fa99c12a35691f79756acd0a72550126b4f45d8ac19657cd3`.
- The API returns request responses in JSON format.

## Groovvee API Error Codes

Groovvee APIs possible error codes. Every request return an appropriate HTTP status code.

| **Error Code** | **Status Code** | **Description** |
| --- | --- | --- |
| 1000 | 400 | Required HTTP header is not defined or malformed. |
| 1005 | 400 | Access token is invalid or malformed. |
| 1006 | 401 | Access token is required. |
| 1007 | 400 | Access token has been expired. |
| 1008 | 403 | Access token does not have the needed privilege (or scope) to perform this action. |
| 1009 | 400 | No privilege (or scope) is assigned to access token by authorization server. |
| 1012 | 400 | Refresh access token is invalid or malformed. |
| 1013 | 400 | Refresh access token has been expired. |
| 1014 | 400 | Refresh access token has been used or revoked. If you get this error code, obtain a new refresh access token. |
| 1041 | 400 | Client identification and secret can not be verified. This error occur when invalid app's client ID and secret are provided. |
| 1042 | 400 | User's provided username or password is invalid. |
| 1043 | 429 | Too many authentication attempts in a given amount of time. |
| 1062 | 400 | Provided data is corrupted, invalid, or malformed. |
| 1063 | 400 | HTTP request body is missing required input or the input is not properly formed. |
| 1064 | 400 | Request not supported, or cannot be processed. |
| 1065 | 404 | The requested resources or data cannot be found. |
| 1066 | 409 | The request could not be completed due to a conflict. An example is when you want to create a resource or change the state to what already exists. |
| 1067 | 400 | Request cannot be processed because the defined allowed timeframe to perform the request has expired. |
| 1068 | 425 | Data or resources not yet ready. This error occured when you try to access data that is still in process. |
| 1085 | 400 | API filter query is invalid or malformed. |
| 1086 | 400 | API pagination query is invalid. |
| 1901 | 500 | The API server has encountered an internal error. |

## APIs documentation

Groovvee API endpoints collection can be accessed using [Insomnia](https://insomnia.rest/) application. Note that you have to be invited into the workspace before you can have access to the collection.
