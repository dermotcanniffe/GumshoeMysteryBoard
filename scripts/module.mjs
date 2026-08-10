/**
 * GUMSHOE Mystery Board - Main Module Entry Point
 * Registers settings, hooks, sidebar controls, and socket listeners.
 */

import { EdgeRegistry } from "./edge-registry.mjs";
import { MysteryBoardApp } from "./mystery-board-app.mjs";
import { AffinityEngine } from "./affinity-engine.mjs";

const MODULE_ID = "gumshoe-mystery-board";

/* -------------------------------------------- */
/*  Module Initialization                        */
/* -------------------------------------------- */

Hooks.once("init", () => {
  console.log(`${MODULE_ID} | Initializing GUMSHOE Mystery Board`);

  // Register world-scoped settings
  _registerSettings();

  // Expose module API on the global game object
  game.modules.get(MODULE_ID).api = {
    openBoard: _openBoard,
    EdgeRegistry,
    AffinityEngine
  };
});

/* -------------------------------------------- */
/*  Module Ready                                 */
/* -------------------------------------------- */

Hooks.once("ready", () => {
  console.log(`${MODULE_ID} | Ready`);

  // Initialize the edge registry singleton
  EdgeRegistry.initialize();

  // Register socket listeners for real-time sync
  _registerSocketListeners();
});

/* -------------------------------------------- */
/*  Sidebar Button Injection                     */
/* -------------------------------------------- */

Hooks.on("getSceneControlButtons", (controls) => {
  // V14: controls is a Record<string, SceneControl>, not an array
  const notesControl = controls.notes;
  if (notesControl) {
    notesControl.tools.mysteryBoard = {
      name: "mysteryBoard",
      title: "GUMSHOE_MYSTERY_BOARD.OpenBoard",
      icon: "fas fa-project-diagram",
      order: Object.keys(notesControl.tools).length,
      button: true,
      visible: true,
      onChange: () => _openBoard()
    };
  }
});

/* -------------------------------------------- */
/*  Journal Entry Update Hook (Auto-Spawn)       */
/* -------------------------------------------- */

Hooks.on("updateJournalEntry", (journal, changes, options, userId) => {
  const flags = changes?.flags?.[MODULE_ID];
  if (!flags) return;

  // If a journal entry was just flagged as a clue node, spawn it onto the board
  if (flags.isClueNode === true) {
    const app = _getActiveBoardApp();
    if (app) {
      app.spawnNode(journal);
    }
  }
});

/* -------------------------------------------- */
/*  Settings Registration                        */
/* -------------------------------------------- */

function _registerSettings() {
  // --- Experimental Settings (hidden from main config, shown in submenu) ---

  // Register a settings submenu for experimental features
  game.settings.registerMenu(MODULE_ID, "experimentalMenu", {
    name: "Experimental Features",
    label: "Configure Experimental Features",
    hint: "Force-directed layout and physics spoiler prevention. These features are experimental and may change.",
    icon: "fas fa-flask",
    type: ExperimentalSettingsForm,
    restricted: true
  });

  // Enable Force-Directed Layout (hidden from main config)
  game.settings.register(MODULE_ID, "enableForceLayout", {
    name: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.EnableForceLayout.Name"),
    hint: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.EnableForceLayout.Hint"),
    scope: "world",
    config: false,
    type: Boolean,
    default: false
  });

  // Render Affinity Weights (hidden from main config)
  game.settings.register(MODULE_ID, "renderAffinityWeights", {
    name: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.RenderAffinityWeights.Name"),
    hint: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.RenderAffinityWeights.Hint"),
    scope: "world",
    config: false,
    type: Boolean,
    default: false
  });

  // Prevent Physics Spoilers (hidden from main config)
  game.settings.register(MODULE_ID, "preventPhysicsSpoilers", {
    name: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.PreventPhysicsSpoilers.Name"),
    hint: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.PreventPhysicsSpoilers.Hint"),
    scope: "world",
    config: false,
    type: Boolean,
    default: true
  });

  // Board Mode (shared vs private)
  game.settings.register(MODULE_ID, "boardMode", {
    name: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardMode.Name"),
    hint: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardMode.Hint"),
    scope: "world",
    config: true,
    type: String,
    choices: {
      shared: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardMode.Choices.shared"),
      private: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardMode.Choices.private")
    },
    default: "shared"
  });

  // Board Theme
  game.settings.register(MODULE_ID, "boardTheme", {
    name: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Name"),
    hint: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Hint"),
    scope: "world",
    config: true,
    type: String,
    choices: {
      corkboard: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Choices.corkboard"),
      chalkboard: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Choices.chalkboard"),
      "chalkboard-dirty": game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Choices.chalkboard-dirty"),
      whiteboard: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Choices.whiteboard"),
      "whiteboard-dirty": game.i18n.localize("GUMSHOE_MYSTERY_BOARD.Settings.BoardTheme.Choices.whiteboard-dirty")
    },
    default: "corkboard"
  });

  // Master Edge Registry (hidden setting, stores edge data)
  game.settings.register(MODULE_ID, "edgeRegistry", {
    scope: "world",
    config: false,
    type: Object,
    default: { edges: [] }
  });

  // Per-user private board layout (hidden setting)
  game.settings.register(MODULE_ID, "privateBoardLayout", {
    scope: "client",
    config: false,
    type: Object,
    default: { nodes: [] }
  });
}

/* -------------------------------------------- */
/*  Socket Listeners                             */
/* -------------------------------------------- */

function _registerSocketListeners() {
  game.socket.on(`module.${MODULE_ID}`, (payload) => {
    switch (payload.action) {
      case "nodeMove":
        _handleRemoteNodeMove(payload);
        break;
      case "edgeCreate":
        _handleRemoteEdgeCreate(payload);
        break;
      case "edgeDelete":
        _handleRemoteEdgeDelete(payload);
        break;
      case "nodeSpawn":
        _handleRemoteNodeSpawn(payload);
        break;
      case "pushToShared":
        _handlePushToShared(payload);
        break;
    }
  });
}

function _handleRemoteNodeMove(payload) {
  const app = _getActiveBoardApp();
  if (app) app.handleRemoteNodeMove(payload.nodeId, payload.x, payload.y);
}

function _handleRemoteEdgeCreate(payload) {
  const app = _getActiveBoardApp();
  if (app) app.handleRemoteEdgeCreate(payload.edge);
}

function _handleRemoteEdgeDelete(payload) {
  const app = _getActiveBoardApp();
  if (app) app.handleRemoteEdgeDelete(payload.edgeId);
}

function _handleRemoteNodeSpawn(payload) {
  const app = _getActiveBoardApp();
  if (app) app.handleRemoteNodeSpawn(payload.journalId);
}

function _handlePushToShared(payload) {
  const app = _getActiveBoardApp();
  if (app) app.handlePushToShared(payload.nodeData);
}

/* -------------------------------------------- */
/*  Helpers                                      */
/* -------------------------------------------- */

let _boardAppInstance = null;

function _openBoard() {
  if (_boardAppInstance && _boardAppInstance.rendered) {
    _boardAppInstance.bringToFront();
  } else {
    _boardAppInstance = new MysteryBoardApp();
    _boardAppInstance.render(true);
  }
}

function _getActiveBoardApp() {
  if (_boardAppInstance?.rendered) return _boardAppInstance;
  return null;
}

/* -------------------------------------------- */
/*  Experimental Settings Form                   */
/* -------------------------------------------- */

class ExperimentalSettingsForm extends FormApplication {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "gumshoe-mystery-board-experimental",
      title: "Mystery Board — Experimental Features",
      template: "modules/gumshoe-mystery-board/templates/experimental-settings.hbs",
      width: 480,
      closeOnSubmit: true
    });
  }

  getData() {
    return {
      enableForceLayout: game.settings.get(MODULE_ID, "enableForceLayout"),
      renderAffinityWeights: game.settings.get(MODULE_ID, "renderAffinityWeights"),
      preventPhysicsSpoilers: game.settings.get(MODULE_ID, "preventPhysicsSpoilers")
    };
  }

  async _updateObject(event, formData) {
    await game.settings.set(MODULE_ID, "enableForceLayout", formData.enableForceLayout);
    await game.settings.set(MODULE_ID, "renderAffinityWeights", formData.renderAffinityWeights);
    await game.settings.set(MODULE_ID, "preventPhysicsSpoilers", formData.preventPhysicsSpoilers);
  }
}

export { MODULE_ID };
