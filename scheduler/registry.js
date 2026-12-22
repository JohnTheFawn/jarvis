const definitions = [
  ...require('../modules/gibson/handlers'),
  ...require('../modules/youtube/handlers'),
];

const handlers = new Map(definitions.map(definition => [definition.name, definition]));
if (handlers.size !== definitions.length) throw new Error('Duplicate handler name');

module.exports = { handlers };
