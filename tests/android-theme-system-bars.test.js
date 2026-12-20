import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
test('Android system navigation bar follows the active RIM theme and disables forced white contrast', () => {
 const native=readFileSync(join(root,'native/android/app/src/main/java/app/rim/android/MainActivity.kt'),'utf8');
 const appearance=readFileSync(join(root,'src/application/appearance-preferences-service.js'),'utf8');
 const bootstrap=readFileSync(join(root,'assets/js/rim-runtime-bootstrap.js'),'utf8');
 const css=readFileSync(join(root,'assets/css/rim.css'),'utf8');
 assert.match(native,/addJavascriptInterface\(RimSystemBarsBridge\(\), "RIMNativeTheme"\)/);
 assert.match(native,/isNavigationBarContrastEnforced = false/);
 assert.match(native,/Color\.TRANSPARENT/);
 assert.match(appearance,/RIMNativeTheme\?\.setSystemBars/);
 assert.match(bootstrap,/RIMNativeTheme\?\.setSystemBars/);
 assert.match(css,/padding-bottom:env\(safe-area-inset-bottom\)/);
});
