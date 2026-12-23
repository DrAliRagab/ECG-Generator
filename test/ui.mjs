import test from 'node:test';
import assert from 'node:assert/strict';
import { editorLevel, editorModes, matchesSetting } from '../src/ui-settings.js';

test('progressive disclosure and multiword setting search', () => {
  assert.deepEqual(editorModes,['Basic','Intermediate','Advanced']);
  assert.equal(editorLevel('Display','layout'),0);
  assert.equal(editorLevel('Display','title'),1);
  assert.equal(editorLevel('Display','heart.qrs.rotation'),2);
  assert.equal(editorLevel('JSON spec (advanced)','btnApplyJson'),2);
  assert.ok(matchesSetting('Atrial rate (bpm)','  BPM atrial '));
  assert.ok(!matchesSetting('Atrial rate (bpm)','rate ventricular'));
});
