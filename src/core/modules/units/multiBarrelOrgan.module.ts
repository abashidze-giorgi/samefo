import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const multiBarrelOrganModule: UnitModuleDefinition = {
  id: 'multi_barrel_organ',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'multi_barrel_organ',
  getParams: (params) => params.units.multi_barrel_organ,
};
