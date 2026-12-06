const LOREBOOK_FORMAT = 'rpgraph-lorebook';
const LOREBOOK_VERSION = '1.0.0';

function lorebookMetadata(value) {
  const formatVersion = typeof value?.version === 'string' ? value.version : undefined;
  return {
    type: 'lorebook',
    protection: 'plain',
    formatVersion,
    lorebookFormatVersion: formatVersion,
    name: typeof value?.name === 'string' ? value.name : '',
    entryCount: Array.isArray(value?.entries) ? value.entries.length : 0,
    compatible:
      value?.format === LOREBOOK_FORMAT &&
      formatVersion === LOREBOOK_VERSION,
  };
}

module.exports = { LOREBOOK_FORMAT, LOREBOOK_VERSION, lorebookMetadata };
