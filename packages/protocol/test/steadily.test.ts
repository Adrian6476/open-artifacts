/** Reading files that another program may hold for a moment (`steadily.ts`). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isRefusal, steadily, whenFree } from '../src/steadily.ts';

const failure = (code: string): Error => Object.assign(new Error(code), { code });

describe('steadily', () => {
  it('looks again when a file refused, and answers what it then finds', async () => {
    for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
      let looks = 0;
      assert.equal(await steadily(() => { if (++looks < 3) throw failure(code); return 'there'; }), 'there');
      assert.equal(looks, 3);
    }
  });

  it('throws the refusal when it does not pass', async () => {
    let looks = 0;
    await assert.rejects(steadily(async () => { looks++; throw failure('EPERM'); }), { code: 'EPERM' });
    assert.equal(looks, 4);
  });

  it('takes any other failure at its word', async () => {
    let looks = 0;
    await assert.rejects(steadily(() => { looks++; throw failure('ENOENT'); }), { code: 'ENOENT' });
    assert.equal(looks, 1);
    assert.deepEqual([failure('ENOENT'), new Error('x'), null, 'EPERM'].map(isRefusal), [false, false, false, false]);
  });
});

describe('whenFree', () => {
  /** Runs `run` as on `platform`. */
  const on = (platform: string, run: () => void): void => {
    const own = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...own, value: platform });
    try {
      run();
    } finally {
      Object.defineProperty(process, 'platform', own);
    }
  };

  it('tries again on Windows while a file is held, and not for ever', () => {
    on('win32', () => {
      for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
        let tries = 0;
        assert.equal(whenFree(() => { if (++tries < 3) throw failure(code); return 'done'; }), 'done');
        assert.equal(tries, 3);
      }
      let tries = 0;
      assert.throws(() => whenFree(() => { tries++; throw failure('EPERM'); }), { code: 'EPERM' });
      assert.equal(tries, 7);
    });
  });

  it('takes a refusal elsewhere, and any other failure, at its word', () => {
    for (const [platform, code] of [['darwin', 'EPERM'], ['linux', 'EACCES'], ['win32', 'ENOENT']] as const) {
      let tries = 0;
      on(platform, () => assert.throws(() => whenFree(() => { tries++; throw failure(code); }), { code }));
      assert.equal(tries, 1);
    }
  });
});
