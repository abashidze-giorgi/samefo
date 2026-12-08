import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const crossbowmanModule: UnitModuleDefinition = {
  id: 'crossbowman',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'crossbowman',
  getParams: (params) => params.units.crossbowman,
};
