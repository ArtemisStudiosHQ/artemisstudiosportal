// The address of your public website, with no slash at the end.
// Example: 'https://yourname.github.io/artemis-studios' or 'https://artemisstudios.com'
// Used for "Back to website" and the "View page" links. While empty, those links stay hidden.
export const SITE_URL = 'https://artemisstudios.dev';

// The payment gateway's address. Demo videos uploaded in the portal are stored on Cloudflare R2 through it,
// so playing them on the website never uses Supabase's download allowance. Empty = store videos in Supabase.
export const MEDIA_GATEWAY_URL = 'https://artemis-gateway.artemisstudios.workers.dev';
