import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const monaspaCavalryModule: UnitModuleDefinition = {
  id: 'monaspa_cavalry',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'monaspa_cavalry',
  getParams: (params) => params.units.monaspa_cavalry,
};
