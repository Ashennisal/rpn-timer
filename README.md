# rpn-timer

## cPanel Passenger hosting

Build the frontend and the standalone server locally:

```sh
npm ci
npm run build
npx esbuild server.ts --bundle --platform=node --format=esm --external:vite --external:lightningcss --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);" --outfile=server.js
```

Use the same application directory and document root for `set.rgcpipeline.church` and `timer.rgcpipeline.church`. Set the Passenger startup file to `server.js` and `NODE_ENV` to `production`. Keep `server.js`, `dist/`, and `package.json` in the application directory. The application directory must be writable so both Passenger workers can share `timer-state.json`. The `timer.` hostname opens the display-only view automatically; `set.` provides the controls.
