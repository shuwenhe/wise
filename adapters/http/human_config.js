'use strict';
// Readiness validation only: this module cannot enable human actions.
const path=require('node:path');
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const FIELDS=new Set(['tenantId','issuer','apiClientId','audience','allowedClients','scopeUri','jwksUri','wiseTenant','mappingPath','approvalRole','humanApprovalEnabled','humanRejectionEnabled']);
function parseHumanConfig(input){
 try{return validate(input)}catch{return null}
}
function validate(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||![Object.prototype,null].includes(Object.getPrototypeOf(input)))return null;
 const keys=Object.keys(input);if(keys.length!==FIELDS.size||keys.some(k=>!FIELDS.has(k)))return null;
 for(const name of FIELDS){const descriptor=Object.getOwnPropertyDescriptor(input,name);if(!descriptor||!Object.hasOwn(descriptor,'value'))return null;}
 const {tenantId,issuer,apiClientId,audience,allowedClients,scopeUri,jwksUri,wiseTenant,mappingPath,approvalRole,humanApprovalEnabled,humanRejectionEnabled}=input;
 if(typeof tenantId!=='string'||!UUID.test(tenantId)||typeof apiClientId!=='string'||!UUID.test(apiClientId)||typeof wiseTenant!=='string'||!UUID.test(wiseTenant))return null;
 if(issuer!==`https://login.microsoftonline.com/${tenantId}/v2.0`||audience!==apiClientId||scopeUri!==`api://${apiClientId}/Decisions.Approve`||jwksUri!==`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`)return null;
 if(!Array.isArray(allowedClients)||allowedClients.length<1||allowedClients.length>64||allowedClients.some(c=>typeof c!=='string'||!UUID.test(c))||new Set(allowedClients).size!==allowedClients.length)return null;
 if(typeof mappingPath!=='string'||!path.isAbsolute(mappingPath)||mappingPath.includes('\0')||approvalRole!=='approver'||humanApprovalEnabled!==false||humanRejectionEnabled!==false)return null;
 return Object.freeze({tenantId,issuer,apiClientId,audience,allowedClients:Object.freeze([...allowedClients]),scopeUri,requiredScope:'Decisions.Approve',jwksUri,wiseTenant,mappingPath,approvalRole,humanApprovalEnabled:false,humanRejectionEnabled:false});
}
module.exports={parseHumanConfig};
