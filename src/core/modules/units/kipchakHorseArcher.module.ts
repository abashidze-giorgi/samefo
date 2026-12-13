import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const kipchakHorseArcherModule: UnitModuleDefinition = {
  id: 'kipchak_horse_archer',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'kipchak_horse_archer',
  getParams: (params) => params.units.kipchak_horse_archer,
};
