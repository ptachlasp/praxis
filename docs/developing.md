# Developing Praxis

```
npm install
npm test          # unit tests (vitest)
npm run build     # type-check, then bundle to main.js (esbuild)
```

The code is in `src/`:

- `task/` reads, writes and changes one task line.
- `model/` builds the vault model.
- `nl/` reads plain-word dates, the typing hint and Quick Task.
- `query/` is the query language.
- `calendar/` and `timeline/` hold the views' layout maths.
- `ui/` holds the views and windows.
- `editor/` holds the in-note features.
- `obsidian/` connects it all to Obsidian.

Pure modules have unit tests in `tests/`. Anything that imports `obsidian` can't be loaded by vitest, so keep testable logic out of those files.

`styles.css` in the plugin folder is written by the build, with the spaces taken out. Edit `src/styles.css` instead.
