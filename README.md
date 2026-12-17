# Sadie June

Portfolio site for Sadie June Butterworth, a Rhode Island artist working in watercolor, music video, album art and printmaking.

**Live at [sadiejune.com](https://sadiejune.com)**

## About

A fast static site: a gallery of all work sorted newest first, a page for each series, and a blog. It is built with [Eleventy](https://www.11ty.dev), styled with plain CSS, and hosted on GitHub Pages. Every push to `main` builds and deploys through GitHub Actions.

## Stack

- Eleventy 3 with Nunjucks templates
- `@11ty/eleventy-img` for responsive, optimized images
- Lightning CSS and html-minifier-terser for small output
- Self-hosted Inter Tight and JetBrains Mono
- GitHub Pages and GitHub Actions for hosting and deploys

## Structure

```
src/         pages, templates, data (JSON), CSS, images
worker/      content editing tools
scripts/     setup and maintenance scripts
.github/     deploy workflow
```

## Run locally

Requires Node 22 or newer.

```bash
npm install
npm start          # dev server with live reload
npm run build      # production build into _site/
```

## Links

- [Instagram](https://www.instagram.com/sadiejunes_artwork/)
- [YouTube](https://www.youtube.com/@sadiemarygeorgieevasyoutub6391)
- [Spotify](https://open.spotify.com/artist/6yPCuxb2O6UxMTKLnsds5S)

## License

The site code is MIT licensed. All artwork, photos, video, music and written content are copyright Sadie June Butterworth, all rights reserved, and are not covered by the MIT license. Please don't reuse them without permission. See [LICENSE](LICENSE) for details.
