/* Shared Markdown table fixture for browser paste and server parsing tests. */
'use strict';

module.exports = Object.freeze({
  header: String.raw`| First\|name | Amount |`,
  delimiter: '| :--- | ---: |',
  body: String.raw`| A\|B | 2 |`,
  captionLine: ': Shared contract',
  expected: {
    headers: ['First|name', 'Amount'],
    align: ['left', 'right'],
    body: ['A|B', '2'],
    caption: 'Shared contract',
  },
});
