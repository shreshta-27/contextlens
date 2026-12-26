import {RetrievalError} from "../modules/web/transport.js";
export const fail=(res,status,code,message)=>res.status(status).json({error:{code,message}});
export function errors(err,req,res,next){if(err.code==="login_required")return fail(res,422,"blocked",err.message);return err instanceof RetrievalError
      ? fail(res, err.status, err.code, err.message)
      : err.status && err.status < 500
        ? fail(res, err.status, "unsupported", "Invalid request body.")
        : fail(res, 500, "internal", "Unable to process request.");}
