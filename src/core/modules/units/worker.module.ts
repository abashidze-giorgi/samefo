import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const workerModule: UnitModuleDefinition = {
  id: 'worker',
  entityType: 'unit',
  supportsGender: true,
  visualKind: 'worker',
  getParams: (params) => params.units.worker,
};
