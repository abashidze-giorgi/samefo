import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const cavalryModule: UnitModuleDefinition = {
  id: 'cavalry',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'cavalry',
  getParams: (params) => params.units.cavalry,
};
