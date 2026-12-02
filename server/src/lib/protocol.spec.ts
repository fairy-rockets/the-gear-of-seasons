import { describe, it } from 'mocha';
import assert from 'assert';

import { pageTitle } from './protocol.js';

describe("protocol", () => {
  describe("pageTitle", () => {
    it("Follows the title with the site name", () => {
      assert.strictEqual(pageTitle('ソラ'), 'ソラ :: the gear of seasons');
    });
  });
});
