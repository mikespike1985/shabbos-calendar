# Shabbos leave-early calendar

A single web page that produces one `.ics` calendar file blocking your diary from the time you
need to leave work until the end of your working day, on every Friday and festival eve in the next
twelve months where leaving early is needed. Appointments are marked out of office and, by default,
private (Outlook honours the private flag; Apple Calendar has no such setting). Candle-lighting times come from [Hebcal](https://www.hebcal.com) for the community you pick.

Nothing is uploaded anywhere. The only network call the page makes is to hebcal.com.

## Files

| File | Purpose |
|---|---|
| `index.html` | The page: form, preview table, download, import instructions |
| `shabbos.js` | Logic: Hebcal request, which eves need an early finish, `.ics` writer |
| `communities.js` | Curated community list with Hebcal geoname ids (generated) |
| `tools/build-communities.mjs` | Regenerates `communities.js` from Hebcal's place search |
| `test/` | Node tests and a captured Hebcal response used as a fixture |

## Run locally

```bash
python3 -m http.server 8787        # from this folder, then open http://localhost:8787/
```

Modules must be served over http; opening `index.html` directly from disk will not work.

## Test

```bash
node --test test/
```

## Change the community list

Edit the names in `tools/build-communities.mjs`, then:

```bash
node tools/build-communities.mjs   # rewrites communities.js; prints any name Hebcal could not match
node --test test/
```

## Deploy to GitHub Pages

1. Create a **public** repository called `shabbos-calendar` on github.com (Pages is free only for
   public repositories).
2. Push `index.html`, `shabbos.js`, `communities.js` and `README.md` to the `main` branch.
3. In the repository, open Settings, then Pages. Under *Build and deployment* choose
   *Deploy from a branch*, branch `main`, folder `/ (root)`, and save.
4. After a minute the page is live at `https://<your-username>.github.io/shabbos-calendar/`.

To update the page, push again. There is no build step.

## How the rules work

- An eve produces an appointment when it falls on Monday to Friday, the day is not itself Yom Tov,
  and candle lighting minus your "leave work" buffer is earlier than your working-day end.
- Festival eves use Hebcal's diaspora calendar (two-day festivals). Erev Yom Kippur and the
  Chol Hamoed eves are included because they are working days.
- Every appointment carries the category `Shabbos` and a stable identifier based on its date.
  Apple Calendar replaces existing appointments on re-import; Outlook generally adds new ones, so
  delete the `Shabbos` category items first and then import the new file.
