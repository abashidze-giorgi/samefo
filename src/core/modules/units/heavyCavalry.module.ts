import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const heavyCavalryModule: UnitModuleDefinition = {
  id: 'heavy_cavalry',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'heavy_cavalry',
  getParams: (params) => params.units.heavy_cavalry,
};
