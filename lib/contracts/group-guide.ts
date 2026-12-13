// A fixed Dashboard destination for the post-setup group invitation guide.
// Auth accepts this named return, never an arbitrary URL from a query string.
export const GROUP_GUIDE_PATH = "/app?view=dashboard&guide=group";
export const GROUP_GUIDE_RETURN = "group-guide";
export const GROUP_GUIDE_SIGN_IN = `/auth/sign-in?return=${GROUP_GUIDE_RETURN}`;
