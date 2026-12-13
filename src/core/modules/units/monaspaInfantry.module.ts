import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const monaspaInfantryModule: UnitModuleDefinition = {
  id: 'monaspa_infantry',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'monaspa_infantry',
  getParams: (params) => params.units.monaspa_infantry,
};
