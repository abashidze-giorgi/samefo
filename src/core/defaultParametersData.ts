export const RAW_GAME_PARAMETERS = {
  "version": 28,
  "general": {
    "gameTitle": "ფეოდალები / შუასაუკუნეების საქართველო RTS",
    "gameSubtitle": "შუასაუკუნეების საქართველოს 2.5D სტრატეგია",
    "defaultRegionalStyle": "adjara",
    "mapWidth": 256,
    "mapHeight": 256,
    "tickRateMs": 120,
    "speedMultipliers": [
      1,
      2
    ],
    "startingWorkersCount": 10,
    "startingBuildingsCount": 0,
    "basePopulationCap": 15,
    "workerGenderLabels": {
      "male": "კაცი",
      "female": "ქალი"
    },
    "gatherRange": 0.65,
    "buildRange": 0.85,
    "dropoffRange": 0.85,
    "farmGatherAmount": 1,
    "repairHpPerSecond": 12,
    "spawnRadius": 2,
    "unitVisualScale": 1,
    "unitMinSpacing": 0.42,
    "darbaziDropoffDurationSec": 1,
    "buildingCollisionScale": 0.72,
    "buildingMinSpacingTiles": 1,
    "defaultAggroRange": 6.5,
    "defendAreaLeashRange": 7.5,
    "skirmishRetreatRatio": 0.5,
    "minZoom": 0.25,
    "maxZoom": 5,
    "defaultZoom": 1
  },
  "mapGeneration": {
    "seed": 1980,
    "starterClearingRadius": 10,
    "forestClusters": {
      "minCount": 30,
      "maxCount": 50,
      "minSize": 30,
      "maxSize": 120
    },
    "quarryClusters": {
      "minCount": 20,
      "maxCount": 50,
      "minSize": 20,
      "maxSize": 50
    },
    "hillClusters": {
      "minCount": 14,
      "maxCount": 24,
      "minSize": 12,
      "maxSize": 32
    },
    "mountainClusters": {
      "minCount": 7,
      "maxCount": 13,
      "minSize": 10,
      "maxSize": 24
    },
    "goldDeposits": {
      "minCount": 4,
      "maxCount": 7
    },
    "ironDeposits": {
      "minCount": 5,
      "maxCount": 9
    },
    "coalDeposits": {
      "minCount": 5,
      "maxCount": 9
    },
    "tileReserves": {
      "woodMin": 2000,
      "woodMax": 5000,
      "stoneMin": 2000,
      "stoneMax": 5000
    },
    "farmEconomy": {
      "initialFoodReserve": 600,
      "reseedWoodCost": 40,
      "sowTimeSec": 12,
      "reseedTimeSec": 15,
      "farmRetryIntervalSec": 5
    }
  },
  "limits": {
    "maxTotalBuildingsPerPlayer": 300,
    "maxTotalUnitsPerPlayer": 499,
    "maxBuildingCounts": {
      "samamasakhliso": 5,
      "house": 50,
      "warehouse": 2,
      "farm": 10,
      "market": 3,
      "coal_mine": 6,
      "iron_mine": 6,
      "gold_mine": 6,
      "smithy": 4,
      "infantry_barracks": 2,
      "archer_barracks": 2,
      "cavalry_barracks": 2,
      "academy": 1,
      "monastery": 2,
      "artillery_foundry": 2,
      "mine": 18,
      "palisade": 200,
      "wood_gate": 30,
      "stone_wall": 200,
      "gate": 30,
      "watchtower": 12
    },
    "maxUnitCounts": {
      "worker": 9999,
      "swordsman": 9999,
      "spearman": 9999,
      "monaspa_infantry": 9999,
      "archer": 9999,
      "crossbowman": 9999,
      "kipchak_horse_archer": 9999,
      "cavalry": 9999,
      "heavy_cavalry": 9999,
      "monaspa_cavalry": 9999,
      "cannon": 9999,
      "multi_barrel_organ": 9999,
      "siege_bombard": 9999
    }
  },
  "resources": {
    "food": {
      "id": "food",
      "name": "საჭმელი",
      "color": "#D99B26",
      "startingAmount": 1000,
      "gatherSpeedPerSec": 1
    },
    "wood": {
      "id": "wood",
      "name": "ხე",
      "color": "#9B6B3E",
      "startingAmount": 1000,
      "gatherSpeedPerSec": 1
    },
    "stone": {
      "id": "stone",
      "name": "ქვა",
      "color": "#A3A198",
      "startingAmount": 500,
      "gatherSpeedPerSec": 1
    },
    "iron": {
      "id": "iron",
      "name": "რკინა",
      "color": "#8293A1",
      "startingAmount": 300,
      "gatherSpeedPerSec": 1
    },
    "gold": {
      "id": "gold",
      "name": "ოქრო",
      "color": "#E5B942",
      "startingAmount": 500,
      "gatherSpeedPerSec": 1
    },
    "coal": {
      "id": "coal",
      "name": "ნახშირი",
      "color": "#6E6A66",
      "startingAmount": 300,
      "gatherSpeedPerSec": 1
    }
  },
  "terrain": {
    "plain": {
      "id": "plain",
      "name": "ვაკე",
      "speedModifierPercent": 0,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 0,
      "buildable": true,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "hill": {
      "id": "hill",
      "name": "გორაკი",
      "speedModifierPercent": -15,
      "attackModifierPercent": 20,
      "defenseModifierPercent": 25,
      "buildable": true,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "mountain": {
      "id": "mountain",
      "name": "მთა (კლდე)",
      "speedModifierPercent": -100,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 0,
      "buildable": false,
      "passable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "forest": {
      "id": "forest",
      "name": "ტყე",
      "speedModifierPercent": -20,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 15,
      "buildable": false,
      "passable": false,
      "gatherResource": "wood",
      "gatherAmount": 10
    },
    "quarry": {
      "id": "quarry",
      "name": "ქვის კარიერი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "passable": true,
      "gatherResource": "stone",
      "gatherAmount": 8
    },
    "gold_deposit": {
      "id": "gold_deposit",
      "name": "ოქროს მადანი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "coal_deposit": {
      "id": "coal_deposit",
      "name": "ნახშირის მადანი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "iron_deposit": {
      "id": "iron_deposit",
      "name": "რკინის მადანი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "road_dirt": {
      "id": "road_dirt",
      "name": "სოფლის გზა",
      "speedModifierPercent": 25,
      "attackModifierPercent": 0,
      "defenseModifierPercent": -5,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "road_cobble": {
      "id": "road_cobble",
      "name": "ფილაქნის (ქვაფენილის) გზა",
      "speedModifierPercent": 50,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 0,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "road_royal": {
      "id": "road_royal",
      "name": "სამეფო გზა",
      "speedModifierPercent": 80,
      "attackModifierPercent": 5,
      "defenseModifierPercent": 0,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "river": {
      "id": "river",
      "name": "მდინარე",
      "speedModifierPercent": -100,
      "attackModifierPercent": -20,
      "defenseModifierPercent": -20,
      "buildable": false,
      "passable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "bridge": {
      "id": "bridge",
      "name": "ხიდი",
      "speedModifierPercent": 15,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 5,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    }
  },
  "roadConstruction": {
    "road_dirt": {
      "cost": {
        "food": 0,
        "wood": 2,
        "stone": 2,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "buildTimeSec": 1,
      "speedBonusPercent": 25,
      "hp": 150,
      "prerequisites": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 1
        }
      ],
      "canUpgradeTo": "road_cobble"
    },
    "road_cobble": {
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 8,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "buildTimeSec": 2,
      "speedBonusPercent": 50,
      "hp": 350,
      "prerequisites": [
        {
          "kind": "building",
          "buildingId": "smithy",
          "minLevel": 1
        }
      ],
      "canUpgradeTo": "road_royal"
    },
    "road_royal": {
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 14,
        "iron": 0,
        "gold": 3,
        "coal": 0
      },
      "buildTimeSec": 3,
      "speedBonusPercent": 80,
      "hp": 600,
      "prerequisites": [
        {
          "kind": "building",
          "buildingId": "academy",
          "minLevel": 1
        },
        {
          "kind": "tech",
          "techId": "tech_royal_roads"
        }
      ],
      "canUpgradeTo": null
    }
  },
  "bridgeConstruction": {
    "wood": {
      "costPerTile": {
        "food": 0,
        "wood": 350,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "buildTimePerTileSec": 75,
      "speedBonusPercent": 15,
      "hpPerTile": 400,
      "blocksHeavyArtillery": true,
      "prerequisites": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 1
        }
      ]
    },
    "stone": {
      "costPerTile": {
        "food": 0,
        "wood": 150,
        "stone": 550,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "buildTimePerTileSec": 105,
      "speedBonusPercent": 45,
      "hpPerTile": 1400,
      "blocksHeavyArtillery": false,
      "prerequisites": [
        {
          "kind": "building",
          "buildingId": "academy",
          "minLevel": 1
        },
        {
          "kind": "tech",
          "techId": "tech_stone_bridges"
        }
      ]
    }
  },
  "buildings": {
    "samamasakhliso": {
      "id": "samamasakhliso",
      "name": "სადროშო დარბაზი",
      "shortName": "დარბაზი",
      "description": "სოფლის მთავარი ცენტრი, იბარებს ყველა რესურსს, წვრთნის გლეხებს და მე-3 დონეზე ხსნის სამეფო მონასპას.",
      "requiresBuildings": [],
      "requirements": [],
      "isDropoff": true,
      "acceptsResources": [
        "wood",
        "stone",
        "food",
        "iron",
        "coal",
        "gold"
      ],
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 2.5,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 5.6,
      "maxLevel": 3,
      "upgradeTimeSec": 25,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 600,
        "stone": 500,
        "iron": 0,
        "gold": 300,
        "coal": 0
      },
      "upgradeCostMultiplier": 2,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 15,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 3000,
      "baseDefense": 10,
      "buildTimeSec": 28,
      "cost": {
        "food": 100,
        "wood": 400,
        "stone": 200,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 6,
      "extractsResources": [],
      "trainsUnits": [
        "worker"
      ],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — საერისთავო დარბაზი",
          "description": "+30% HP, +15 პოპულაცია, გლეხების წვრთნა +25%.",
          "upgradeTimeSec": 25,
          "cost": {
            "food": 0,
            "wood": 600,
            "stone": 500,
            "iron": 0,
            "gold": 300,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 30
            },
            {
              "kind": "population_flat",
              "value": 15
            },
            {
              "kind": "train_speed_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — სამეფო რეზიდენცია",
          "description": "+30% HP, +15 პოპულაცია, ხსნის მონასპას წვრთნას ყაზარმებში.",
          "upgradeTimeSec": 40,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 1200,
            "iron": 500,
            "gold": 800,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 30
            },
            {
              "kind": "population_flat",
              "value": 15
            }
          ],
          "requirements": []
        }
      ]
    },
    "house": {
      "id": "house",
      "name": "აჭარული ოდა-სახლი",
      "shortName": "ოდა-სახლი",
      "description": "საცხოვრებელი ოდა-სახლი. ყოველი დონე ზრდის მოსახლეობის ლიმიტს +6-ით.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1.05,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.4,
      "maxLevel": 3,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 120,
        "stone": 80,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 6,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 600,
      "baseDefense": 4,
      "buildTimeSec": 8,
      "cost": {
        "food": 0,
        "wood": 100,
        "stone": 40,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 6,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — ორსართულიანი ოდა",
          "description": "+25% HP, +6 პოპულაცია.",
          "upgradeTimeSec": 12,
          "cost": {
            "food": 0,
            "wood": 120,
            "stone": 80,
            "iron": 0,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            },
            {
              "kind": "population_flat",
              "value": 6
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — ქვის საძირკვლიანი ოდა",
          "description": "+25% HP, +6 პოპულაცია.",
          "upgradeTimeSec": 16,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 180,
            "iron": 40,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            },
            {
              "kind": "population_flat",
              "value": 6
            }
          ],
          "requirements": []
        }
      ]
    },
    "warehouse": {
      "id": "warehouse",
      "name": "ბეღელი და საწყობი",
      "shortName": "საწყობი",
      "description": "რესურსების ჩასაბარებელი პუნქტი (ხე, ქვა, საჭმელი). ხსნის ბაზარსა და გამაგრებებს; მე-3 დონე იძლევა +10% ჩაბარების ბონუსს.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": true,
      "acceptsResources": [
        "wood",
        "stone",
        "food"
      ],
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1.5,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.8,
      "maxLevel": 3,
      "upgradeTimeSec": 14,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 250,
        "stone": 200,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 1100,
      "baseDefense": 6,
      "buildTimeSec": 10,
      "cost": {
        "food": 0,
        "wood": 150,
        "stone": 100,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 6,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — გამაგრებული ბეღელი",
          "description": "იკვლევს ქვისმთლელთა გილდიას (+35% ქვის მოპოვება).",
          "upgradeTimeSec": 16,
          "cost": {
            "food": 0,
            "wood": 250,
            "stone": 200,
            "iron": 0,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — სამეფო ბეღელი",
          "description": "ყველა ჩაბარებულ რესურსზე +10% ბონუსი.",
          "upgradeTimeSec": 22,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 400,
            "iron": 150,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            },
            {
              "kind": "dropoff_bonus_percent",
              "value": 10
            }
          ],
          "requirements": []
        }
      ]
    },
    "farm": {
      "id": "farm",
      "name": "ყანა და წისქვილი (ფერმა)",
      "shortName": "ფერმა",
      "description": "საწყისი მარაგი: 600 საჭმელი (მაქს. 6 გლეხი). ამოწურვისას ითესება 40 ხით (ხელით ან ავტომატურად).",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1.15,
      "maxWorkers": 6,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 3.8,
      "maxLevel": 3,
      "upgradeTimeSec": 16,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 250,
        "stone": 0,
        "iron": 80,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 20,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 800,
      "baseDefense": 4,
      "buildTimeSec": 10,
      "cost": {
        "food": 0,
        "wood": 180,
        "stone": 50,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 5,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — გაფართოებული ყანა",
          "description": "+250 საჭმლის მარაგი ყოველ დათესვაზე (ჯამში 850).",
          "upgradeTimeSec": 16,
          "cost": {
            "food": 0,
            "wood": 250,
            "stone": 0,
            "iron": 80,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "resource_reserve_flat",
              "value": 250
            },
            {
              "kind": "hp_percent",
              "value": 20
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — ნაყოფიერი მამულის ყანა",
          "description": "+350 საჭმლის მარაგი ყოველ დათესვაზე (ჯამში 1200) და ხსნის სარწყავ არხებს.",
          "upgradeTimeSec": 22,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 300,
            "iron": 150,
            "gold": 100,
            "coal": 0
          },
          "effects": [
            {
              "kind": "resource_reserve_flat",
              "value": 350
            },
            {
              "kind": "hp_percent",
              "value": 20
            }
          ],
          "requirements": []
        }
      ]
    },
    "coal_mine": {
      "id": "coal_mine",
      "name": "ნახშირის მაღარო",
      "shortName": "ნახშირის მაღარო",
      "description": "იდგმება მხოლოდ 2×2 ნახშირის საბადოზე. გამომუშავება: 7.0 / 10.5 / 14.0 წამში.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.6,
      "maxLevel": 3,
      "upgradeTimeSec": 18,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 400,
        "stone": 300,
        "iron": 0,
        "gold": 150,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": "coal",
      "requiredTerrain": "coal_deposit",
      "maxHp": 1200,
      "baseDefense": 6,
      "buildTimeSec": 14,
      "cost": {
        "food": 0,
        "wood": 250,
        "stone": 120,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 7
      },
      "productionCycleSec": 1,
      "extractsResources": [
        "coal"
      ],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — ღრმა ნახშირის მაღარო",
          "description": "ნახშირის მოპოვება იზრდება 10.5 ერთ./წმ-მდე (+50%).",
          "upgradeTimeSec": 18,
          "cost": {
            "food": 0,
            "wood": 400,
            "stone": 300,
            "iron": 0,
            "gold": 150,
            "coal": 0
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 50
            },
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — სამეფო ნახშირის შახტა",
          "description": "ნახშირის მოპოვება იზრდება 14.0 ერთ./წმ-მდე (+100%).",
          "upgradeTimeSec": 26,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 600,
            "iron": 300,
            "gold": 350,
            "coal": 0
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 50
            },
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        }
      ]
    },
    "iron_mine": {
      "id": "iron_mine",
      "name": "რკინის მაღარო",
      "shortName": "რკინის მაღარო",
      "description": "იდგმება მხოლოდ 2×2 რკინის საბადოზე. გამომუშავება: 8.0 / 12.0 / 16.0 წამში. ხსნის სამჭედლოს.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.6,
      "maxLevel": 3,
      "upgradeTimeSec": 18,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 400,
        "stone": 300,
        "iron": 0,
        "gold": 150,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": "iron",
      "requiredTerrain": "iron_deposit",
      "maxHp": 1200,
      "baseDefense": 6,
      "buildTimeSec": 14,
      "cost": {
        "food": 0,
        "wood": 250,
        "stone": 120,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 8,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 1,
      "extractsResources": [
        "iron"
      ],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — ღრმა რკინის მაღარო",
          "description": "რკინის მოპოვება იზრდება 12.0 ერთ./წმ-მდე (+50%).",
          "upgradeTimeSec": 18,
          "cost": {
            "food": 0,
            "wood": 400,
            "stone": 300,
            "iron": 0,
            "gold": 150,
            "coal": 0
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 50
            },
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — სამეფო რკინის შახტა",
          "description": "რკინის მოპოვება იზრდება 16.0 ერთ./წმ-მდე (+100%).",
          "upgradeTimeSec": 26,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 600,
            "iron": 0,
            "gold": 350,
            "coal": 300
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 50
            },
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        }
      ]
    },
    "gold_mine": {
      "id": "gold_mine",
      "name": "ოქროს მაღარო",
      "shortName": "ოქროს მაღარო",
      "description": "იდგმება მხოლოდ 2×2 ოქროს საბადოზე. გამომუშავება: 5.0 / 7.5 / 10.0 წამში.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.6,
      "maxLevel": 3,
      "upgradeTimeSec": 20,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 500,
        "stone": 400,
        "iron": 200,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.65,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": "gold",
      "requiredTerrain": "gold_deposit",
      "maxHp": 1200,
      "baseDefense": 6,
      "buildTimeSec": 16,
      "cost": {
        "food": 0,
        "wood": 300,
        "stone": 200,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 5,
        "coal": 0
      },
      "productionCycleSec": 1,
      "extractsResources": [
        "gold"
      ],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — ღრმა ოქროს მაღარო",
          "description": "ოქროს მოპოვება იზრდება 7.5 ერთ./წმ-მდე (+50%).",
          "upgradeTimeSec": 20,
          "cost": {
            "food": 0,
            "wood": 500,
            "stone": 400,
            "iron": 200,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 50
            },
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — სამეფო ოქროს მაღარო",
          "description": "ოქროს მოპოვება იზრდება 10.0 ერთ./წმ-მდე (+100%).",
          "upgradeTimeSec": 28,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 800,
            "iron": 400,
            "gold": 0,
            "coal": 400
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 50
            },
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        }
      ]
    },
    "market": {
      "id": "market",
      "name": "ქარვასლა (ბაზარი)",
      "shortName": "ბაზარი",
      "description": "დინამიკური გაცვლა: გაყიდული რესურსი იაფდება, ნაყიდი ძვირდება (საკომისიო 20%).",
      "requiresBuildings": [
        "warehouse"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 3,
      "footprintH": 2,
      "visualScale": 4.2,
      "maxLevel": 1,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 1300,
      "baseDefense": 6,
      "buildTimeSec": 14,
      "cost": {
        "food": 0,
        "wood": 300,
        "stone": 200,
        "iron": 0,
        "gold": 100,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": []
    },
    "smithy": {
      "id": "smithy",
      "name": "სამჭედლო",
      "shortName": "სამჭედლო",
      "description": "ხსნის ყაზარმებს, სასწავლებელს და ფილაქნის გზას. აქ იკვლევს იარაღის, ჯავშნის, ფარების, ისრისპირების, ცხენის ჯავშნის და არტილერიის გამოგონებებს.",
      "requiresBuildings": [
        "samamasakhliso",
        "farm",
        "iron_mine"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 4,
      "maxLevel": 3,
      "upgradeTimeSec": 18,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 350,
        "iron": 300,
        "gold": 0,
        "coal": 250
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 1500,
      "baseDefense": 9,
      "buildTimeSec": 16,
      "cost": {
        "food": 0,
        "wood": 300,
        "stone": 250,
        "iron": 150,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — საჯავშნე სამჭედლო",
          "description": "ხსნის ჯაჭვის პერანგის გამოჭედვას.",
          "upgradeTimeSec": 20,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 350,
            "iron": 300,
            "gold": 0,
            "coal": 250
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — ბულატის სამჭედლო",
          "description": "ხსნის ბულატის (დამასკური) ფოლადის ტექნოლოგიას.",
          "upgradeTimeSec": 28,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 0,
            "iron": 600,
            "gold": 400,
            "coal": 500
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        }
      ]
    },
    "infantry_barracks": {
      "id": "infantry_barracks",
      "name": "სპას ყაზარმა",
      "shortName": "სპას ყაზარმა",
      "description": "წვრთნის ფარ-ხმლიან მოლაშქრეებს (Lv1), მეშუბეებს (Lv2) და სამეფო მონასპა ქვეითებს (Lv3), ასევე აძლიერებს თითოეული ქვეითის შეტევასა და დაცვას (Lv 1–12).",
      "requiresBuildings": [
        "smithy"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 2,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 4.8,
      "maxLevel": 3,
      "upgradeTimeSec": 22,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 500,
        "stone": 400,
        "iron": 250,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.65,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 2000,
      "baseDefense": 10,
      "buildTimeSec": 22,
      "cost": {
        "food": 0,
        "wood": 400,
        "stone": 300,
        "iron": 150,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [
        "swordsman",
        "spearman",
        "monaspa_infantry"
      ],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — მეშუბეთა ყაზარმა",
          "description": "ხსნის მეშუბეებს და მძიმე ფარების კვლევას.",
          "upgradeTimeSec": 22,
          "cost": {
            "food": 0,
            "wood": 500,
            "stone": 400,
            "iron": 250,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — მონასპას გვარდიის ყაზარმა",
          "description": "ხსნის ტაძრეულ მონასპა ქვეითს (ითხოვს დარბაზი Lv3).",
          "upgradeTimeSec": 32,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 800,
            "iron": 500,
            "gold": 450,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": [
            {
              "kind": "building",
              "buildingId": "samamasakhliso",
              "minLevel": 3
            }
          ]
        }
      ]
    },
    "archer_barracks": {
      "id": "archer_barracks",
      "name": "მოისართა სასროლეთი (მშვილდოსნების ყაზარმა)",
      "shortName": "სასროლეთი",
      "description": "წვრთნის მოისრებს (Lv1), მეარბალეტეებს (Lv2) და ყივჩაღ ცხენოსან მოისრებს (Lv3), ასევე აძლიერებს თითოეული მსროლელის შეტევასა და დაცვას (Lv 1–12).",
      "requiresBuildings": [
        "smithy"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 2,
      "footprintW": 3,
      "footprintH": 2,
      "visualScale": 4.2,
      "maxLevel": 3,
      "upgradeTimeSec": 20,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 550,
        "stone": 0,
        "iron": 300,
        "gold": 200,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 1800,
      "baseDefense": 8,
      "buildTimeSec": 20,
      "cost": {
        "food": 0,
        "wood": 450,
        "stone": 200,
        "iron": 100,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [
        "archer",
        "crossbowman",
        "kipchak_horse_archer"
      ],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — მეარბალეტეთა სასროლეთი",
          "description": "ხსნის მეარბალეტეს და მშვილდის გაძლიერებულ ლარს.",
          "upgradeTimeSec": 20,
          "cost": {
            "food": 0,
            "wood": 550,
            "stone": 0,
            "iron": 300,
            "gold": 200,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — ყივჩაღ მოისართა ბანაკი",
          "description": "ხსნის ყივჩაღ ცხენოსან მოისარს (ითხოვს აკადემია Lv2).",
          "upgradeTimeSec": 30,
          "cost": {
            "food": 0,
            "wood": 700,
            "stone": 0,
            "iron": 400,
            "gold": 500,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": [
            {
              "kind": "building",
              "buildingId": "academy",
              "minLevel": 2
            }
          ]
        }
      ]
    },
    "cavalry_barracks": {
      "id": "cavalry_barracks",
      "name": "მხედრების ყაზარმა (საჯინიბო)",
      "shortName": "საჯინიბო",
      "description": "წვრთნის მსუბუქ მხედრებს (Lv1), აზნაურ მხედრებს (Lv2) და სამეფო მონასპა მხედრებს (Lv3), ასევე აძლიერებს თითოეული მხედრის შეტევასა და დაცვას (Lv 1–12).",
      "requiresBuildings": [
        "smithy"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 2,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 4.6,
      "maxLevel": 3,
      "upgradeTimeSec": 24,
      "upgradeBaseCost": {
        "food": 600,
        "wood": 0,
        "stone": 0,
        "iron": 400,
        "gold": 350,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.65,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 2100,
      "baseDefense": 9,
      "buildTimeSec": 22,
      "cost": {
        "food": 0,
        "wood": 550,
        "stone": 350,
        "iron": 0,
        "gold": 250,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [
        "cavalry",
        "heavy_cavalry",
        "monaspa_cavalry"
      ],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — აზნაურთა საჯინიბო",
          "description": "ხსნის მძიმე აზნაურ მხედარს.",
          "upgradeTimeSec": 24,
          "cost": {
            "food": 600,
            "wood": 0,
            "stone": 0,
            "iron": 400,
            "gold": 350,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — სამეფო მონასპას საჯინიბო",
          "description": "ხსნის მონასპა მხედარსა და ცხენის ჯავშანს (ითხოვს დარბაზი Lv3).",
          "upgradeTimeSec": 34,
          "cost": {
            "food": 900,
            "wood": 0,
            "stone": 0,
            "iron": 600,
            "gold": 650,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": [
            {
              "kind": "building",
              "buildingId": "samamasakhliso",
              "minLevel": 3
            }
          ]
        }
      ]
    },
    "academy": {
      "id": "academy",
      "name": "სასწავლებელი (აკადემია)",
      "shortName": "აკადემია",
      "description": "მეცნიერებისა და სამხედრო ტაქტიკის ცენტრი. ხსნის ქვის ხიდებს, სამეფო გზებს, საბრძოლო წყობას, უზანგს, მშვილდის ლარს, ბალისტიკას და ზარაფხანას.",
      "requiresBuildings": [
        "smithy"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 5.2,
      "maxLevel": 3,
      "upgradeTimeSec": 26,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 800,
        "iron": 0,
        "gold": 600,
        "coal": 300
      },
      "upgradeCostMultiplier": 1.7,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 2200,
      "baseDefense": 9,
      "buildTimeSec": 24,
      "cost": {
        "food": 0,
        "wood": 500,
        "stone": 600,
        "iron": 0,
        "gold": 400,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — გელათის სამეფო აკადემია",
          "description": "ხსნის სამეფო გზას, სამეფო სტრატეგიას და ბალისტიკას.",
          "upgradeTimeSec": 26,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 800,
            "iron": 0,
            "gold": 600,
            "coal": 300
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — უმაღლესი სამეფო დარბაზი",
          "description": "ხსნის სამეფო ზარაფხანას (არმიის ოქროს შენახვის ხარჯის -40% შემცირება).",
          "upgradeTimeSec": 36,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 1200,
            "iron": 400,
            "gold": 1000,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        }
      ]
    },
    "monastery": {
      "id": "monastery",
      "name": "მონასტერი",
      "shortName": "მონასტერი",
      "description": "სამკურნალო და სასულიერო სავანე (მაქს. 2). რადიუსში თანდათან კურნავს საკუთარ დაჭრილ იუნიტებს (+6 HP/წმ, 5.5 უჯრა). მზად არის შემდგომი აპგრეიდებისა და აკადემიის გამოგონებებისთვის.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 1
        }
      ],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1.5,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 4.8,
      "maxLevel": 1,
      "upgradeTimeSec": 25,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 250,
        "stone": 300,
        "iron": 0,
        "gold": 120,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "healRadius": 5.5,
      "healHpPerSec": 6,
      "healAllies": false,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 1400,
      "baseDefense": 8,
      "buildTimeSec": 18,
      "cost": {
        "food": 0,
        "wood": 140,
        "stone": 180,
        "iron": 0,
        "gold": 40,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": []
    },
    "artillery_foundry": {
      "id": "artillery_foundry",
      "name": "საზარბაზნე სახელოსნო (არსენალი)",
      "shortName": "არსენალი",
      "description": "ასხამს ბრინჯაოს ზარბაზნებს (Lv1), მრავალლულიან არღანს (Lv2) და საალყო ბომბარდას (Lv3).",
      "requiresBuildings": [
        "smithy",
        "academy"
      ],
      "requirements": [],
      "isDropoff": false,
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 2,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 4.8,
      "maxLevel": 3,
      "upgradeTimeSec": 28,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 600,
        "gold": 500,
        "coal": 600
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 2400,
      "baseDefense": 11,
      "buildTimeSec": 26,
      "cost": {
        "food": 0,
        "wood": 700,
        "stone": 700,
        "iron": 500,
        "gold": 400,
        "coal": 400
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [
        "cannon",
        "multi_barrel_organ",
        "siege_bombard"
      ],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — მრავალლულიანი არსენალი",
          "description": "ხსნის მრავალლულიან არღანს და კარტეჩის გასროლას.",
          "upgradeTimeSec": 28,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 0,
            "iron": 600,
            "gold": 500,
            "coal": 600
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — საალყო ზარბაზნების სამსხმელო",
          "description": "ხსნის უმძიმეს საალყო ბომბარდას.",
          "upgradeTimeSec": 38,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 0,
            "iron": 900,
            "gold": 800,
            "coal": 900
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 25
            }
          ],
          "requirements": []
        }
      ]
    },
    "palisade": {
      "id": "palisade",
      "name": "ხის მესერი",
      "shortName": "მესერი",
      "description": "მსუბუქი თავდაცვითი ღობე. იგება დასაწყისი-დასასრული ხაზით, დაბრკოლებების შემოვლით.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "isFortification": true,
      "allowAdjacentWall": true,
      "placementMode": "drag_line_tile",
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 1,
      "footprintH": 1,
      "visualScale": 1.9,
      "maxLevel": 1,
      "upgradeTimeSec": 8,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 700,
      "baseDefense": 6,
      "buildTimeSec": 3,
      "cost": {
        "food": 0,
        "wood": 15,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": []
    },
    "stone_wall": {
      "id": "stone_wall",
      "name": "ციხე-გალავანი (კედელი)",
      "shortName": "გალავანი",
      "description": "თლილი ქვის კედელი (15 ქვა/უჯრა, 2800 HP). იგება დასაწყისი-დასასრული ხაზით დაბრკოლებების შემოვლით.",
      "requiresBuildings": [
        "warehouse"
      ],
      "requirements": [],
      "isDropoff": false,
      "isFortification": true,
      "allowAdjacentWall": true,
      "placementMode": "drag_line_tile",
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 1,
      "footprintH": 1,
      "visualScale": 2.3,
      "maxLevel": 1,
      "upgradeTimeSec": 10,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 2800,
      "baseDefense": 14,
      "buildTimeSec": 5,
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 15,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": []
    },
    "wood_gate": {
      "id": "wood_gate",
      "name": "ხის კარიბჭე",
      "shortName": "ხის კარიბჭე",
      "description": "სამუჯრიანი (3×1 / 1×3) ხის თაღოვანი კარიბჭე შუაში 1 გზით. იდგმება პირდაპირ მესერზე ან გზაზე; განბლოკილი კარი საკუთარი იუნიტების მიახლოებისას თავისით იღება და იკეტება.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "requirements": [],
      "isDropoff": false,
      "isFortification": true,
      "isGate": true,
      "allowAdjacentWall": true,
      "placementMode": "single",
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 3,
      "footprintH": 1,
      "visualScale": 5.3,
      "maxLevel": 1,
      "upgradeTimeSec": 10,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 1300,
      "baseDefense": 8,
      "buildTimeSec": 6,
      "cost": {
        "food": 0,
        "wood": 35,
        "stone": 10,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": []
    },
    "gate": {
      "id": "gate",
      "name": "ქვის კარიბჭე",
      "shortName": "ქვის კარიბჭე",
      "description": "დიდი ოთხუჯრიანი (4×1 / 1×4) ქვის კარიბჭე შუაში 2-ზოლიანი გზით. იდგმება პირდაპირ გალავანზე ან გზაზე; განბლოკილი კარი საკუთარი იუნიტების მიახლოებისას თავისით იღება და იკეტება.",
      "requiresBuildings": [
        "warehouse"
      ],
      "requirements": [],
      "isDropoff": false,
      "isFortification": true,
      "isGate": true,
      "allowAdjacentWall": true,
      "placementMode": "single",
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "footprintW": 4,
      "footprintH": 1,
      "visualScale": 6.2,
      "maxLevel": 1,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 4200,
      "baseDefense": 14,
      "buildTimeSec": 9,
      "cost": {
        "food": 0,
        "wood": 35,
        "stone": 75,
        "iron": 15,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": []
    },
    "watchtower": {
      "id": "watchtower",
      "name": "სათოფური კოშკი",
      "shortName": "კოშკი",
      "description": "თავდაცვითი კოშკი (მაქს. 12). Lv1: ისრები (შეტევა 22, მანძილი 6.5). Lv2: ზარბაზნის ბირთვები (შეტევა 55, მანძილი 8.0).",
      "requiresBuildings": [
        "warehouse"
      ],
      "requirements": [],
      "isDropoff": false,
      "isFortification": true,
      "allowAdjacentWall": true,
      "placementMode": "single",
      "demolishable": true,
      "demolishRefundRatio": 0.5,
      "costMultiplierPerExisting": 1,
      "attackDamage": 22,
      "attackRange": 6.5,
      "attackCooldownSec": 1.4,
      "projectileStyle": "arc",
      "projectileSpeed": 12.0,
      "projectileAccuracy": 0.92,
      "projectileArcHeight": 1.5,
      "footprintW": 1,
      "footprintH": 1,
      "visualScale": 4.5,
      "maxLevel": 2,
      "upgradeTimeSec": 20,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 300,
        "iron": 150,
        "gold": 0,
        "coal": 150
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 35,
      "populationBonus": 0,
      "mineOreVisual": null,
      "requiredTerrain": null,
      "maxHp": 4500,
      "baseDefense": 12,
      "buildTimeSec": 14,
      "cost": {
        "food": 0,
        "wood": 150,
        "stone": 250,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — საზარბაზნე ციხე-კოშკი",
          "description": "ისვრის ზარბაზნის ბირთვებს (შეტევა 55, რადიუსი 8.0). ითხოვს ბრინჯაოს ზარბაზნების ჩამოსხმას.",
          "upgradeTimeSec": 22,
          "cost": {
            "food": 0,
            "wood": 0,
            "stone": 300,
            "iron": 150,
            "gold": 0,
            "coal": 150
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 35
            },
            {
              "kind": "tower_attack_flat",
              "value": 33
            },
            {
              "kind": "tower_range_flat",
              "value": 1.5
            },
            {
              "kind": "tower_cannonballs",
              "value": 1
            }
          ],
          "requirements": [
            {
              "kind": "tech",
              "techId": "tech_bronze_ordnance"
            }
          ]
        }
      ]
    }
  },
  "units": {
    "worker": {
      "id": "worker",
      "name": "გლეხი (ქალი/კაცი)",
      "description": "აგროვებს ხეს, ქვას, საჭმელს; თესავს ფერმას; აშენებს და არემონტებს შენობებს, გზებს, ღობეებსა და ხიდებს.",
      "branch": "civilian",
      "requiredBuildingLevel": 1,
      "requirements": [],
      "maxHp": 75,
      "baseAttack": 4,
      "baseDefense": 1,
      "baseSpeed": 1,
      "attackRange": 1,
      "attackCooldownSec": 1.4,
      "trainTimeSec": 8,
      "canBuild": true,
      "gatherCycleSec": 1,
      "carryCapacity": 15,
      "upkeepPerSec": {
        "food": 0.05
      },
      "cost": {
        "food": 50,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      }
    },
    "swordsman": {
      "id": "swordsman",
      "name": "ფარ-ხმლიანი მოლაშქრე",
      "description": "ქართველი ქვეითი მეომარი ფარითა და ხმლით. ძლიერია ახლო ბრძოლაში.",
      "branch": "infantry",
      "requiredBuildingLevel": 1,
      "requirements": [],
      "maxHp": 250,
      "baseAttack": 18,
      "baseDefense": 8,
      "baseSpeed": 0.875,
      "attackRange": 1.1,
      "attackCooldownSec": 1.2,
      "trainTimeSec": 12,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "upkeepPerSec": {
        "food": 0.2
      },
      "cost": {
        "food": 60,
        "wood": 0,
        "stone": 0,
        "iron": 20,
        "gold": 0,
        "coal": 0
      }
    },
    "spearman": {
      "id": "spearman",
      "name": "მეშუბე (შუბოსანი)",
      "description": "მძიმე ქვეითი გრძელი შუბით (+16 ბონუსი კავალერიის წინააღმდეგ). იხსნება სპას ყაზარმის II დონეზე.",
      "branch": "infantry",
      "requiredBuildingLevel": 2,
      "requirements": [],
      "maxHp": 190,
      "baseAttack": 22,
      "baseDefense": 11,
      "baseSpeed": 0.825,
      "attackRange": 1.8,
      "attackCooldownSec": 1.3,
      "trainTimeSec": 16,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "vsCavalryAttackAdd": 16,
      "upkeepPerSec": {
        "food": 0.2
      },
      "cost": {
        "food": 80,
        "wood": 0,
        "stone": 0,
        "iron": 45,
        "gold": 15,
        "coal": 0
      }
    },
    "monaspa_infantry": {
      "id": "monaspa_infantry",
      "name": "მონასპა (ტაძრეული ქვეითი)",
      "description": "სამეფო გვარდიის ელიტური ქვეითი უმძიმესი ჯავშნით. ითხოვს სპას ყაზარმას Lv3 და სადროშო დარბაზს Lv3.",
      "branch": "infantry",
      "requiredBuildingLevel": 3,
      "requirements": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 3
        }
      ],
      "maxHp": 380,
      "baseAttack": 32,
      "baseDefense": 17,
      "baseSpeed": 0.9,
      "attackRange": 1.2,
      "attackCooldownSec": 1.15,
      "trainTimeSec": 24,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "upkeepPerSec": {
        "food": 0.2,
        "gold": 0.15
      },
      "cost": {
        "food": 120,
        "wood": 0,
        "stone": 0,
        "iron": 90,
        "gold": 75,
        "coal": 0
      }
    },
    "archer": {
      "id": "archer",
      "name": "მოისარი (მშვილდოსანი)",
      "description": "შორსმსროლელი მოისარი პარაბოლური რკალით (გალავანზე ზემოდან სროლა). გორაკიდან 1.25× ზიანი და +0.8 მანძილი; 1.35 უჯრაზე ახლოს სროლა იბლოკება.",
      "branch": "ranged",
      "requiredBuildingLevel": 1,
      "requirements": [],
      "maxHp": 150,
      "baseAttack": 15,
      "baseDefense": 3,
      "baseSpeed": 0.975,
      "attackRange": 4.2,
      "minAttackRange": 1.35,
      "highGroundRangeBonus": 0.8,
      "attackCooldownSec": 1.4,
      "trainTimeSec": 13,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "highGroundDamageMult": 1.25,
      "projectileStyle": "arc",
      "projectileSpeed": 9.5,
      "projectileAccuracy": 0.85,
      "projectileArcHeight": 1.35,
      "upkeepPerSec": {
        "food": 0.2
      },
      "cost": {
        "food": 50,
        "wood": 30,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      }
    },
    "crossbowman": {
      "id": "crossbowman",
      "name": "მეარბალეტე",
      "description": "მძიმე მსროლელი სწორი გამჭოლი ბოლტით (50% ჯავშნის გაჭრა). გორაკიდან +0.8 მანძილი; კლდე და კედელი ბლოკავს სწორ სროლას; 1.35 უჯრაზე ახლოს იბლოკება.",
      "branch": "ranged",
      "requiredBuildingLevel": 2,
      "requirements": [],
      "maxHp": 125,
      "baseAttack": 24,
      "baseDefense": 5,
      "baseSpeed": 0.875,
      "attackRange": 4.8,
      "minAttackRange": 1.35,
      "highGroundRangeBonus": 0.8,
      "attackCooldownSec": 1.65,
      "trainTimeSec": 18,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "armorPiercing": 0.5,
      "projectileStyle": "flat",
      "projectileSpeed": 16.5,
      "projectileAccuracy": 0.94,
      "projectileArcHeight": 0.14,
      "upkeepPerSec": {
        "food": 0.2
      },
      "cost": {
        "food": 70,
        "wood": 40,
        "stone": 0,
        "iron": 30,
        "gold": 0,
        "coal": 0
      }
    },
    "kipchak_horse_archer": {
      "id": "kipchak_horse_archer",
      "name": "ყივჩაღი ცხენოსანი მოისარი",
      "description": "სწრაფი ცხენოსანი მოისარი მოძრაობაში პარაბოლური სროლის უნარით. გორაკიდან +0.8 მანძილი; 1.1 უჯრაზე ახლოს სროლა იბლოკება.",
      "branch": "ranged",
      "requiredBuildingLevel": 3,
      "requirements": [
        {
          "kind": "building",
          "buildingId": "academy",
          "minLevel": 2
        }
      ],
      "maxHp": 270,
      "baseAttack": 21,
      "baseDefense": 7,
      "baseSpeed": 1.375,
      "attackRange": 4.4,
      "minAttackRange": 1.1,
      "highGroundRangeBonus": 0.8,
      "attackCooldownSec": 1.35,
      "trainTimeSec": 22,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "isMounted": true,
      "fireWhileMoving": true,
      "projectileStyle": "arc",
      "projectileSpeed": 10.0,
      "projectileAccuracy": 0.76,
      "projectileArcHeight": 1.15,
      "upkeepPerSec": {
        "food": 0.2,
        "gold": 0.15
      },
      "cost": {
        "food": 150,
        "wood": 60,
        "stone": 0,
        "iron": 0,
        "gold": 70,
        "coal": 0
      }
    },
    "cavalry": {
      "id": "cavalry",
      "name": "მსუბუქი მხედარი",
      "description": "სწრაფი კავალერისტი ფლანგური იერიშებისა და მზვერავი რეიდებისთვის.",
      "branch": "cavalry",
      "requiredBuildingLevel": 1,
      "requirements": [],
      "maxHp": 350,
      "baseAttack": 24,
      "baseDefense": 9,
      "baseSpeed": 1.4,
      "attackRange": 1.2,
      "attackCooldownSec": 1.1,
      "trainTimeSec": 18,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "isMounted": true,
      "upkeepPerSec": {
        "food": 0.25
      },
      "cost": {
        "food": 120,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 40,
        "coal": 0
      }
    },
    "heavy_cavalry": {
      "id": "heavy_cavalry",
      "name": "აზნაური მხედარი",
      "description": "აბჯროსანი ქართველი აზნაური კავალერისტი. იხსნება საჯინიბოს II დონეზე.",
      "branch": "cavalry",
      "requiredBuildingLevel": 2,
      "requirements": [],
      "maxHp": 420,
      "baseAttack": 34,
      "baseDefense": 14,
      "baseSpeed": 1.275,
      "attackRange": 1.2,
      "attackCooldownSec": 1.15,
      "trainTimeSec": 25,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "isMounted": true,
      "upkeepPerSec": {
        "food": 0.25,
        "gold": 0.15
      },
      "cost": {
        "food": 180,
        "wood": 0,
        "stone": 0,
        "iron": 80,
        "gold": 90,
        "coal": 0
      }
    },
    "monaspa_cavalry": {
      "id": "monaspa_cavalry",
      "name": "მონასპა მხედარი (სამეფო გვარდია)",
      "description": "უმძლავრესი სამეფო მძიმე კავალერია. ითხოვს საჯინიბოს Lv3 და სადროშო დარბაზს Lv3.",
      "branch": "cavalry",
      "requiredBuildingLevel": 3,
      "requirements": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 3
        }
      ],
      "maxHp": 540,
      "baseAttack": 44,
      "baseDefense": 19,
      "baseSpeed": 1.325,
      "attackRange": 1.3,
      "attackCooldownSec": 1.1,
      "trainTimeSec": 32,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "isMounted": true,
      "upkeepPerSec": {
        "food": 0.3,
        "gold": 0.25
      },
      "cost": {
        "food": 250,
        "wood": 0,
        "stone": 0,
        "iron": 120,
        "gold": 160,
        "coal": 0
      }
    },
    "cannon": {
      "id": "cannon",
      "name": "ბრინჯაოს საველე ზარბაზანი",
      "description": "შორი მანძილის საველე არტილერია (9.0 რადიუსი, 1.8 AoE). გასროლა: 3 რკინა, 4 ნახშირი. დაუცველი შესაძლოა მტერმა ჩაიგდოს.",
      "branch": "artillery",
      "requiredBuildingLevel": 1,
      "requirements": [],
      "maxHp": 220,
      "baseAttack": 95,
      "baseDefense": 4,
      "baseSpeed": 0.45,
      "attackRange": 9,
      "attackCooldownSec": 3.4,
      "trainTimeSec": 35,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "splashRadius": 1.8,
      "buildingDamageMultiplier": 1.5,
      "capturableWhenUnguarded": true,
      "isHeavyArtillery": true,
      "upkeepPerSec": {
        "gold": 0.35
      },
      "ammoCostPerShot": {
        "iron": 3,
        "coal": 4
      },
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 300,
        "gold": 200,
        "coal": 250
      }
    },
    "multi_barrel_organ": {
      "id": "multi_barrel_organ",
      "name": "მრავალლულიანი არღანი",
      "description": "მძლავრი ზალპური არტილერია დიდი გაშლის რადიუსით (2.6 AoE). გასროლა: 6 რკინა, 8 ნახშირი. იხსნება არსენალის II დონეზე.",
      "branch": "artillery",
      "requiredBuildingLevel": 2,
      "requirements": [],
      "maxHp": 200,
      "baseAttack": 140,
      "baseDefense": 3,
      "baseSpeed": 0.425,
      "attackRange": 7.5,
      "attackCooldownSec": 3.8,
      "trainTimeSec": 45,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "splashRadius": 2.6,
      "buildingDamageMultiplier": 1.25,
      "capturableWhenUnguarded": true,
      "isHeavyArtillery": true,
      "upkeepPerSec": {
        "gold": 0.45
      },
      "ammoCostPerShot": {
        "iron": 6,
        "coal": 8
      },
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 400,
        "gold": 350,
        "coal": 400
      }
    },
    "siege_bombard": {
      "id": "siege_bombard",
      "name": "საალყო ბომბარდა",
      "description": "უმძიმესი საალყო ქვემეხი (11.0 რადიუსი, 2.5× ზიანი შენობებსა და გალავნებზე). გასროლა: 8 რკინა, 10 ნახშირი.",
      "branch": "artillery",
      "requiredBuildingLevel": 3,
      "requirements": [],
      "maxHp": 260,
      "baseAttack": 260,
      "baseDefense": 5,
      "baseSpeed": 0.35,
      "attackRange": 11,
      "attackCooldownSec": 4.6,
      "trainTimeSec": 55,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "splashRadius": 2.2,
      "buildingDamageMultiplier": 2.5,
      "capturableWhenUnguarded": true,
      "isHeavyArtillery": true,
      "upkeepPerSec": {
        "gold": 0.55
      },
      "ammoCostPerShot": {
        "iron": 8,
        "coal": 10
      },
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 500,
        "gold": 450,
        "coal": 500
      }
    }
  },
  "technologies": {
    "tech_wheelbarrows": {
      "id": "tech_wheelbarrows",
      "name": "საზიდარი ურიკები",
      "description": "ზრდის გლეხების ტვირთამწეობას (+10 ერთეული).",
      "buildingModuleId": "warehouse",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 25,
      "value": 10,
      "effectKind": "carry_capacity_flat",
      "cost": {
        "food": 100,
        "wood": 200,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_stonemasonry": {
      "id": "tech_stonemasonry",
      "name": "ქვისმთლელთა გილდია",
      "description": "ზრდის გლეხების მიერ ქვის მოპოვების სიჩქარეს (+35%).",
      "buildingModuleId": "warehouse",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 35,
      "value": 35,
      "effectKind": "stone_gather_percent",
      "cost": {
        "food": 300,
        "wood": 0,
        "stone": 0,
        "iron": 150,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_iron_plow": {
      "id": "tech_iron_plow",
      "name": "რკინის გუთანი",
      "description": "აჩქარებს ფერმიდან საჭმლის მოსავლის აღებას (+25%).",
      "buildingModuleId": "farm",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 30,
      "value": 25,
      "effectKind": "farm_gather_percent",
      "cost": {
        "food": 0,
        "wood": 220,
        "stone": 0,
        "iron": 120,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_irrigation_channels": {
      "id": "tech_irrigation_channels",
      "name": "სარწყავი არხები",
      "description": "მნიშვნელოვნად ზრდის საჭმლის მოპოვების სიჩქარეს (+35%).",
      "buildingModuleId": "farm",
      "requiredBuildingLevel": 3,
      "researchTimeSec": 45,
      "value": 35,
      "effectKind": "farm_gather_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 450,
        "iron": 0,
        "gold": 250,
        "coal": 0
      },
      "requirements": []
    },
    "tech_steel_forging": {
      "id": "tech_steel_forging",
      "name": "ფოლადის წრთობა",
      "description": "ზრდის ყველა ხელჩართული და კავალერიის იუნიტის შეტევას (+20%).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 35,
      "value": 20,
      "effectKind": "melee_cavalry_attack_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 300,
        "gold": 0,
        "coal": 200
      },
      "requirements": []
    },
    "tech_deep_shafts": {
      "id": "tech_deep_shafts",
      "name": "ღრმა შახტის გამაგრება",
      "description": "ზრდის ყველა მაღაროს მოპოვების სიჩქარეს (+25%).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 40,
      "value": 25,
      "effectKind": "mine_output_percent",
      "cost": {
        "food": 0,
        "wood": 400,
        "stone": 0,
        "iron": 250,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_chainmail_armor": {
      "id": "tech_chainmail_armor",
      "name": "ჯაჭვის პერანგის გამოჭედვა",
      "description": "ზრდის ყველა ბიოლოგიური საბრძოლო იუნიტის დაცვას (+20%).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 45,
      "value": 20,
      "effectKind": "defense_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 400,
        "gold": 0,
        "coal": 300
      },
      "requirements": []
    },
    "tech_damascus_steel": {
      "id": "tech_damascus_steel",
      "name": "ბულატის (დამასკური) ფოლადი",
      "description": "ზრდის ყველა ხელჩართული და კავალერიის იუნიტის შეტევას (+25%).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 3,
      "researchTimeSec": 60,
      "value": 25,
      "effectKind": "melee_cavalry_attack_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 750,
        "gold": 450,
        "coal": 600
      },
      "requirements": []
    },
    "tech_infantry_drill": {
      "id": "tech_infantry_drill",
      "name": "სპას საბრძოლო წყობა",
      "description": "აძლიერებს ქვეითი სპას შეტევას (+18%).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 30,
      "value": 18,
      "effectKind": "infantry_attack_percent",
      "cost": {
        "food": 300,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 200,
        "coal": 0
      },
      "requirements": []
    },
    "tech_heavy_shields": {
      "id": "tech_heavy_shields",
      "name": "მძიმე ფარები",
      "description": "აძლევს ქვეითებს +5 დამატებით დაცვას ისრებისა და მსროლელების წინააღმდეგ.",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 40,
      "value": 5,
      "effectKind": "infantry_ranged_defense_flat",
      "cost": {
        "food": 0,
        "wood": 350,
        "stone": 0,
        "iron": 250,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_fletching": {
      "id": "tech_fletching",
      "name": "ფოლადის ისრისპირები",
      "description": "ზრდის მშვილდოსნების, მეარბალეტეებისა და ცხენოსანი მოისრების შეტევას (+18%).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 30,
      "value": 18,
      "effectKind": "ranged_attack_percent",
      "cost": {
        "food": 0,
        "wood": 250,
        "stone": 0,
        "iron": 200,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_extended_bow_range": {
      "id": "tech_extended_bow_range",
      "name": "მშვილდის გაძლიერებული ლარი",
      "description": "ზრდის ყველა მსროლელი იუნიტის სროლის მანძილს (+0.8 უჯრა).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 40,
      "value": 0.8,
      "effectKind": "ranged_range_flat",
      "cost": {
        "food": 0,
        "wood": 350,
        "stone": 0,
        "iron": 0,
        "gold": 250,
        "coal": 0
      },
      "requirements": []
    },
    "tech_stirrups": {
      "id": "tech_stirrups",
      "name": "რკინის უზანგი",
      "description": "ზრდის მხედრების გადაადგილების სიჩქარეს (+15%).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 30,
      "value": 15,
      "effectKind": "cavalry_speed_percent",
      "cost": {
        "food": 300,
        "wood": 0,
        "stone": 0,
        "iron": 200,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_horse_barding": {
      "id": "tech_horse_barding",
      "name": "ცხენის ჯავშანი (ბარდი)",
      "description": "ზრდის ყველა მხედრის სიცოცხლეს (+25% HP).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 3,
      "researchTimeSec": 50,
      "value": 25,
      "effectKind": "cavalry_hp_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 600,
        "gold": 500,
        "coal": 0
      },
      "requirements": []
    },
    "tech_architecture": {
      "id": "tech_architecture",
      "name": "ქართული ხუროთმოძღვრება",
      "description": "აჩქარებს ყველა შენობის მშენებლობას და შეკეთებას (+25%).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 40,
      "value": 25,
      "effectKind": "build_speed_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 400,
        "iron": 0,
        "gold": 300,
        "coal": 0
      },
      "requirements": []
    },
    "tech_stone_bridges": {
      "id": "tech_stone_bridges",
      "name": "ქვის ხიდების არქიტექტურა",
      "description": "ხსნის ქვის მრავალთაღიანი ხიდის აშენებას და ხის ხიდების ქვაზე გადაყვანას.",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 40,
      "value": 1,
      "effectKind": "stone_bridges",
      "cost": {
        "food": 0,
        "wood": 200,
        "stone": 500,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "requirements": []
    },
    "tech_royal_roads": {
      "id": "tech_royal_roads",
      "name": "სამეფო საფოსტო გზების მოწყობა",
      "description": "ხსნის სამეფო გზის მშენებლობას (+80% გადაადგილების სიჩქარე).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 45,
      "value": 1,
      "effectKind": "royal_roads",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 600,
        "iron": 0,
        "gold": 450,
        "coal": 0
      },
      "requirements": []
    },
    "tech_royal_tactics": {
      "id": "tech_royal_tactics",
      "name": "სამეფო სტრატეგია (ამირსპასალარის რეფორმა)",
      "description": "ზრდის გლეხების მიერ ყველა რესურსის მოპოვების სიჩქარეს (+20%).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 55,
      "value": 20,
      "effectKind": "gather_speed_percent",
      "cost": {
        "food": 600,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 600,
        "coal": 0
      },
      "requirements": []
    },
    "tech_ballistics_gunpowder": {
      "id": "tech_ballistics_gunpowder",
      "name": "დენთისა და ბალისტიკის ფორმულა",
      "description": "ამცირებს ყველა არტილერიის გადატენის დროს (-25%).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 50,
      "value": 25,
      "effectKind": "artillery_reload_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 500,
        "coal": 500
      },
      "requirements": []
    },
    "tech_royal_mint": {
      "id": "tech_royal_mint",
      "name": "სამეფო ზარაფხანა",
      "description": "ამცირებს არმიის ოქროს შენახვის ხარჯს (-40%).",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 3,
      "researchTimeSec": 65,
      "value": 40,
      "effectKind": "gold_upkeep_reduction_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 500,
        "iron": 0,
        "gold": 1000,
        "coal": 0
      },
      "requirements": []
    },
    "tech_bronze_ordnance": {
      "id": "tech_bronze_ordnance",
      "name": "ბრინჯაოს ზარბაზნების ჩამოსხმა",
      "description": "აძლიერებს არტილერიის შეტევას (+25%) და ხსნის სათოფური კოშკის II დონეს (ზარბაზნის ბირთვები).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 45,
      "value": 25,
      "effectKind": "artillery_attack_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 400,
        "gold": 0,
        "coal": 400
      },
      "requirements": []
    },
    "tech_grapeshot_canister": {
      "id": "tech_grapeshot_canister",
      "name": "კარტეჩის (ფინდიხის) გასროლა",
      "description": "ზრდის არტილერიის ახლო მანძილის AoE გაშლას (+60%, ანუ 1.6×).",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 3,
      "researchTimeSec": 55,
      "value": 60,
      "effectKind": "artillery_close_aoe_percent",
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 600,
        "gold": 400,
        "coal": 600
      },
      "requirements": []
    }
  },
  "modifiers": {
    "smithyAttackBonusPercent": 0,
    "smithyDefenseBonusPercent": 0,
    "smithyMaxStacks": 0,
    "extraWorkerBuildSpeedPercent": 45,
    "mineOnDepositBonusPercent": 0,
    "mineOutputBonusPerLevelPercent": 50,
    "farmAdjacentHallBonusPercent": 0,
    "defenseMitigationPercentPerPoint": 3,
    "maxDefenseMitigationPercent": 65,
    "minimumDamage": 2,
    "bulkBuildingCostIncreasePercent": 0,
    "gatherVillageBonusPercent": 0,
    "demolishRefundRatio": 0.5,
    "starvationHpLossPerSec": 5,
    "bankruptcyAttackPenalty": 0.5,
    "marketBaseFeePercent": 20,
    "marketPriceShiftPer100": 0.05
  },
  "unitUpgradeConfig": {
    "maxLevel": 12,
    "bonusPerLevelPercent": 10,
    "researchTimeSec": 15,
    "baseGoldCost": 50,
    "baseSecondaryCost": 50,
    "costMultiplier": 1.75,
    "levelAmounts": [
      50,
      90,
      155,
      270,
      475,
      830,
      1450,
      2540,
      4450,
      7800,
      13600,
      23800
    ]
  },
  "factions": {
    "playerHouseColors": [
      "#9E2A2B",
      "#2B59C3",
      "#2E7D32",
      "#C89B3C",
      "#7B3E98",
      "#0F766E"
    ],
    "ownColor": "#22C55E",
    "allyColor": "#2563EB",
    "enemyColor": "#DC2626",
    "neutralColor": "#A8A29E",
    "allyFactionName": "მოკავშირე სამთავრო",
    "enemyFactionName": "მტრის გარნიზონი",
    "neutralFactionName": "ნეიტრალური"
  }
} as const;
