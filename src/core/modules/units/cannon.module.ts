import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const cannonModule: UnitModuleDefinition = {
  id: 'cannon',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'cannon',
  getParams: (params) => params.units.cannon,
};
