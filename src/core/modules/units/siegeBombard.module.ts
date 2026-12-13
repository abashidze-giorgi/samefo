import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const siegeBombardModule: UnitModuleDefinition = {
  id: 'siege_bombard',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'siege_bombard',
  getParams: (params) => params.units.siege_bombard,
};
