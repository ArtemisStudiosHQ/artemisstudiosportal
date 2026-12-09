# Artemis Studios — Studio Portal

Your private admin page for the website: add and edit projects, set moon phases, add screenshots and
download links, and read contact messages. It is hosted on its own, apart from the public website,
and nothing on the public website links to it.

Everything you change here is saved in Supabase, and the public website reads from Supabase,
so changes appear on the live site straight away. You never need to re-upload the website for them.

## Host it on GitHub Pages

1. On GitHub, create a new repository for the portal, for example `studio-portal`
   (any name; a name that isn't obvious is fine).
2. Upload **everything inside this folder** (including the hidden `.nojekyll` file).
3. In the repository: **Settings → Pages → Deploy from a branch → main → / (root) → Save**.
4. After a minute or two it is live at `https://YOUR-USERNAME.github.io/studio-portal/`.
   Bookmark that address on your computer and phone. That is how you reach the portal.

Free GitHub Pages sites need a **public** repository, so anyone could see these files, but that is
safe: they hold no secrets. Only accounts you added as studio admins can sign in and change anything,
and only they can read messages. The Supabase key in `supabase-config.js` is the public
"publishable" key, made to be visible. The page also tells search engines not to list it.

## One setting: your website's address

Open `portal-config.js` and put your public website's address between the quotes, for example:

```js
export const SITE_URL = 'https://your-username.github.io/artemis-studios';
```

This makes "Back to website" and each project's "View page" link work. Until it is set, those links
stay hidden and everything else works normally. Upload the changed file to the portal repository.

## Keep in step with the website

- `supabase-config.js` must match the one in the website folder. If you ever move to a different
  Supabase project, update both.
- `styles.css` and `blend.css` are copies of the website's, so the portal looks the same. After a
  redesign you can copy the new ones over, or leave the portal as it is; it works either way.
- After changing a file here, bump its `?v=` number in `index.html` so browsers fetch the new copy.
