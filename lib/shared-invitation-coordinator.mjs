// Inactive runtime candidate. No production callers or built-in transport. Never retries.
// Dependencies are injected so each boundary can be fault-tested with a synthetic provider.
// The caller must validate rollout, authenticated authorization and configuration before opting in.
export async function coordinateInvitation({enabled,prepare,begin,transport,finish}){
 if(enabled!==true)return 'disabled';
 if([prepare,begin,transport,finish].some(fn=>typeof fn!=='function'))return 'configuration_blocked';
 let claim;
 try{claim=await prepare();}catch{return 'review_required';}
 if(claim===null)return 'claim_blocked';
 if(typeof claim?.claimId!=='string'||!claim.claimId)return 'review_required';
 let authorized;
 try{authorized=await begin(claim.claimId);}catch{return 'review_required';}
 if(authorized!==true)return 'review_required';
 // A lost prepare/begin response cannot be safely retried. Exactly one call is attempted
 // by this invocation after a definitive CAS success. Provider ambiguity is terminal review.
 let outcome='unknown';
 try{if(await transport()===true)outcome='accepted';}catch{/* unknown: never retry */}
 let state;
 try{state=await finish(claim.claimId,outcome);}catch{return 'review_required';}
 return outcome==='accepted'&&state==='accepted'?'provider_accepted':'review_required';
}
