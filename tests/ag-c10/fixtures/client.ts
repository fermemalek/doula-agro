export const IS_ISOLATED_TEST_MODE=true;
export const supabase=new Proxy({}, {get(_t,k){throw Error('APPEL CLOUD INTERDIT: '+String(k))}}) as any;
