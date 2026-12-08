import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const swordsmanModule: UnitModuleDefinition = {
  id: 'swordsman',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'swordsman',
  getParams: (params) => params.units.swordsman,
};
