# Fremdcode

`three.bundle.js` ist [three.js](https://threejs.org) **r187** (MIT-Lizenz, siehe `THREE-LICENSE.txt`)
plus die Addons `Sky` und `BufferGeometryUtils`, zu einer Datei gebündelt und verkleinert.
So braucht das Spiel kein `npm install`.

Neu bauen (nur nötig für ein three.js-Update):

```bash
mkdir /tmp/t && cd /tmp/t && npm init -y && npm i three esbuild
cat > entry.js <<'X'
export * from 'three';
export { Sky } from 'three/addons/objects/Sky.js';
export * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
X
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=none --outfile=three.bundle.js
```
