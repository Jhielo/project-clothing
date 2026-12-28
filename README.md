# BLACKROSE Exhibition

A clothing showcase that shows every piece full screen, front and back, with an admin page for adding clothes from pictures.

## Run it

```
npm install
npm run dev
```

- Site: http://localhost:5173
- Admin: http://localhost:5173/admin (choose a password the first time)

## Add clothes

1. Open `/admin` and drop in the front and back as two files, or one picture that shows both.
2. If one picture shows both, check the two boxes. Then check each cut-out. Paint with **Bring back** if something is missing, or **Erase** if something is left over.
3. Add a name and press **Save**.

What works best:

| Picture | Result |
| --- | --- |
| Transparent PNG or WebP | Used as it is |
| Any other photo | The background is removed for you, in a few seconds. Plain backgrounds work best |
| One sheet with front and back | Split in two for you. Text and detail pictures are left out |

Take the front and back from the same distance. Pictures are kept up to 2400 pixels on the longest side and are never stretched or enlarged when saved.
Aim for at least 1500 pixels tall.

## Add a colour

Open a piece, press **Add colour**, and drop in the pictures of that colour.
To swap the pictures of a colour you already have, select it and press **Replace front and back together**.

## Put it online

```
npm run build
npm start
```

This needs a host that runs Node 22.18 or newer and keeps files on disk, because the admin saves to `data/`.
Cutting out a background uses about 2 GB of memory for a moment. With less, the site still works, but add pictures as transparent PNGs.
Static hosts such as GitHub Pages or Netlify cannot run the admin.

| Setting | Use |
| --- | --- |
| `ADMIN_PASSWORD` | The admin password. Set this on a host, where the first password cannot be chosen in the browser. |
| `PORT` | Defaults to 3000 |
| `DATA_DIR` | Where clothes are saved. Defaults to `data/` |

## Good to know

- Clothes live in `data/catalog.json` and `data/uploads/`. Back up that folder.
- Forgot the password? Delete `data/auth.json` and open `/admin` again on this computer.
- Backgrounds are removed on your own server by the model in `server/models/`. Pictures are not sent to another service.
- `legacy/` holds the first version of the site. Nothing uses it.
