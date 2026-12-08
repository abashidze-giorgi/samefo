import { EntityRegistry } from '../registry/entityRegistry.ts';
import { samamasakhlisoModule } from './buildings/samamasakhliso.module.ts';
import { houseModule } from './buildings/house.module.ts';
import { warehouseModule } from './buildings/warehouse.module.ts';
import { farmModule } from './buildings/farm.module.ts';
import { marketModule } from './buildings/market.module.ts';
import { coalMineModule } from './buildings/coalMine.module.ts';
import { ironMineModule } from './buildings/ironMine.module.ts';
import { goldMineModule } from './buildings/goldMine.module.ts';
import { smithyModule } from './buildings/smithy.module.ts';
import { infantryBarracksModule } from './buildings/infantryBarracks.module.ts';
import { archerBarracksModule } from './buildings/archerBarracks.module.ts';
import { cavalryBarracksModule } from './buildings/cavalryBarracks.module.ts';
import { academyModule } from './buildings/academy.module.ts';
import { artilleryFoundryModule } from './buildings/artilleryFoundry.module.ts';
import { workerModule } from './units/worker.module.ts';
import { swordsmanModule } from './units/swordsman.module.ts';
import { spearmanModule } from './units/spearman.module.ts';
import { archerModule } from './units/archer.module.ts';
import { crossbowmanModule } from './units/crossbowman.module.ts';
import { cavalryModule } from './units/cavalry.module.ts';
import { heavyCavalryModule } from './units/heavyCavalry.module.ts';
import { registerAttackCalculators } from '../actions/attack.action.ts';
import { registerDefenseCalculators } from '../actions/defense.action.ts';
import { registerSpeedCalculators } from '../actions/speed.action.ts';
import { registerBuildCalculators } from '../actions/build.action.ts';
import { registerCostCalculators } from '../actions/cost.action.ts';
import { registerProductionCalculators } from '../actions/production.action.ts';
import { registerGatherCalculators } from '../actions/gather.action.ts';

let initialized = false;

export function registerAllModules(): void {
  if (initialized) return;
  initialized = true;

  // 1. Register 14 Building Modules (sorted by development tier)
  EntityRegistry.registerBuilding(samamasakhlisoModule);
  EntityRegistry.registerBuilding(houseModule);
  EntityRegistry.registerBuilding(warehouseModule);
  EntityRegistry.registerBuilding(farmModule);
  EntityRegistry.registerBuilding(marketModule);
  EntityRegistry.registerBuilding(coalMineModule);
  EntityRegistry.registerBuilding(ironMineModule);
  EntityRegistry.registerBuilding(goldMineModule);
  EntityRegistry.registerBuilding(smithyModule);
  EntityRegistry.registerBuilding(infantryBarracksModule);
  EntityRegistry.registerBuilding(archerBarracksModule);
  EntityRegistry.registerBuilding(cavalryBarracksModule);
  EntityRegistry.registerBuilding(academyModule);
  EntityRegistry.registerBuilding(artilleryFoundryModule);

  // 2. Register 7 Unit Modules (Worker + 3 Military Branches × 2 Tiers)
  EntityRegistry.registerUnit(workerModule);
  EntityRegistry.registerUnit(swordsmanModule);
  EntityRegistry.registerUnit(spearmanModule);
  EntityRegistry.registerUnit(archerModule);
  EntityRegistry.registerUnit(crossbowmanModule);
  EntityRegistry.registerUnit(cavalryModule);
  EntityRegistry.registerUnit(heavyCavalryModule);

  // 3. Register Action Calculator Modules
  registerAttackCalculators();
  registerDefenseCalculators();
  registerSpeedCalculators();
  registerBuildCalculators();
  registerCostCalculators();
  registerProductionCalculators();
  registerGatherCalculators();
}
