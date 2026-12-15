import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detectPerfProfile, renderPixelRatio} from '../src/perf.js';
test('TV: render 1080 even in lower CSS modes, keep UHD within one HD target and preserve lite/phone', () => {
  const tv = detectPerfProfile({search:'?tv=1'});
  for(const [w,h,ratio] of [[1280,720,1],[1280,720,1.5],[1920,1080,1],[3840,2160,1],[960,540,2]]) {
    const scale = renderPixelRatio(tv,w,h,ratio);
    assert.deepEqual([Math.floor(w*scale), Math.floor(h*scale)], [1920,1080]);
  }
  assert.equal(renderPixelRatio(detectPerfProfile({search:'?tier=tvlite'}),1280,720,2),1);
  assert.equal(renderPixelRatio(detectPerfProfile({search:''}),390,844,3),2);
  assert.equal(renderPixelRatio(tv,1,1,1),2);
});
