import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const archerModule: UnitModuleDefinition = {
  id: 'archer',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'archer',
  getParams: (params) => params.units.archer,
};
