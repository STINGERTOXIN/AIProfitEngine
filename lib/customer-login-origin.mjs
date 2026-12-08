// Production remains the default. Preview requires explicit opt-in and an exact branch alias.
export function customerLoginOrigin(env){
 const origin=env.ONBOARDING_ORIGIN;
 if(origin==='https://aiprofitengine.ai'&&env.CUSTOMER_PREVIEW_LOGIN_ENABLED!=='true')return origin;
 if(env.CUSTOMER_PREVIEW_LOGIN_ENABLED==='true'&&origin==='https://phase9a-customer-leads-20261208.aiprofitengine.pages.dev')return origin;
 return null;
}
