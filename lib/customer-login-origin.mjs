// Production remains the default. Preview requires explicit opt-in and an exact branch alias.
export function customerLoginOrigin(env){
 const origin=env.ONBOARDING_ORIGIN;
 if(origin==='https://aiprofitengine.ai'&&env.CUSTOMER_PREVIEW_LOGIN_ENABLED!=='true')return origin;
 if(env.CUSTOMER_PREVIEW_LOGIN_ENABLED==='true'&&origin==='https://phase9b-ai-drafts-20261210.aiprofitengine.pages.dev')return origin;
 if(env.CUSTOMER_PREVIEW_LOGIN_ENABLED==='true'&&env.CUSTOMER_DRAFT_REVIEW_ENABLED==='true'&&env.CUSTOMER_DRAFTS_PILOT_BUSINESS_ID==='9001'&&origin==='https://phase9c-draft-review-2026121.aiprofitengine.pages.dev')return origin;
 if(env.CUSTOMER_PREVIEW_LOGIN_ENABLED==='true'&&env.CUSTOMER_DRAFT_REVIEW_ENABLED==='true'&&env.CUSTOMER_DRAFTS_PILOT_BUSINESS_ID==='9001'&&origin==='https://phase9d-pilot-dashboard-2026.aiprofitengine.pages.dev')return origin;
 return null;
}
