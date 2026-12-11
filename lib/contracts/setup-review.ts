// A destination only: no account identity, draft values or sign-in credential.
export const SETUP_REVIEW_RETURN = "setup-review";
export const SETUP_REVIEW_PATH = `/app?view=${SETUP_REVIEW_RETURN}`;
export const SETUP_REVIEW_SIGN_IN = `/auth/sign-in?return=${SETUP_REVIEW_RETURN}`;
