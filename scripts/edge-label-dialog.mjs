/**
 * GUMSHOE Mystery Board - Edge Label Dialog
 * A FormApplication popup that appears when a user completes an edge-creation drag.
 * Allows the user to label the relationship, choose a color, and toggle dashed style.
 */

import { EdgeRegistry } from "./edge-registry.mjs";
import { AffinityEngine } from "./affinity-engine.mjs";

const MODULE_ID = "gumshoe-mystery-board";

export class EdgeLabelDialog extends FormApplication {

  /* -------------------------------------------- */
  /*  Static Factory                              */
  /* -------------------------------------------- */

  /**
   * Open the edge label dialog for a new connection between two nodes.
   * @param {NodeState} sourceNode
   * @param {NodeState} targetNode
   * @returns {EdgeLabelDialog}
   */
  static prompt(sourceNode, targetNode) {
    const dialog = new EdgeLabelDialog({ sourceNode, targetNode });
    dialog.render(true);
    return dialog;
  }

  /* -------------------------------------------- */
  /*  Constructor                                 */
  /* -------------------------------------------- */

  /**
   * @param {object} data
   * @param {NodeState} data.sourceNode
   * @param {NodeState} data.targetNode
   * @param {object} [options]
   */
  constructor(data, options = {}) {
    super(data, options);
    this.sourceNode = data.sourceNode;
    this.targetNode = data.targetNode;
  }

  /* -------------------------------------------- */
  /*  Application Configuration                  */
  /* -------------------------------------------- */

  /** @override */
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "edge-label-dialog",
      title: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.EdgeDialog.Title"),
      template: "modules/gumshoe-mystery-board/templates/edge-label-dialog.hbs",
      classes: ["edge-label-dialog"],
      width: 320,
      height: "auto",
      closeOnSubmit: true,
      submitOnChange: false
    });
  }

  /* -------------------------------------------- */
  /*  Data Preparation                           */
  /* -------------------------------------------- */

  /** @override */
  getData(options = {}) {
    const previewAffinity = AffinityEngine.computeAffinity(
      this.sourceNode.id,
      this.targetNode.id
    );

    return {
      sourceName: this.sourceNode.name,
      targetName: this.targetNode.name,
      previewAffinity: (previewAffinity * 100).toFixed(0),
      defaultColor: "#dc143c",
      labels: {
        label: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.EdgeDialog.Label"),
        color: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.EdgeDialog.Color"),
        dashed: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.EdgeDialog.Dashed"),
        save: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.EdgeDialog.Save"),
        cancel: game.i18n.localize("GUMSHOE_MYSTERY_BOARD.EdgeDialog.Cancel")
      }
    };
  }

  /* -------------------------------------------- */
  /*  Form Submission                            */
  /* -------------------------------------------- */

  /** @override */
  async _updateObject(event, formData) {
    const label = formData.label?.trim() ?? "";
    const color = formData.color || "#dc143c";
    const dash = formData.dash ?? false;

    // Compute the affinity weight for this new edge
    const affinityWeight = AffinityEngine.computeAffinity(
      this.sourceNode.id,
      this.targetNode.id
    );

    // Create the edge in the registry
    await EdgeRegistry.create({
      source: this.sourceNode.id,
      target: this.targetNode.id,
      label,
      affinityWeight,
      style: { color, dash }
    });

    ui.notifications.info(
      `Connection created: ${this.sourceNode.name} → ${this.targetNode.name}`
    );
  }

  /* -------------------------------------------- */
  /*  Event Listeners                            */
  /* -------------------------------------------- */

  /** @override */
  activateListeners(html) {
    super.activateListeners(html);

    // Cancel button
    html.find('[data-action="cancel"]').on("click", () => {
      this.close();
    });

    // Live color preview on the line preview element
    html.find('input[name="color"]').on("input", (e) => {
      const preview = html.find(".edge-preview-line");
      if (preview.length) {
        preview.css("background-color", e.target.value);
      }
    });

    // Live dash preview
    html.find('input[name="dash"]').on("change", (e) => {
      const preview = html.find(".edge-preview-line");
      if (preview.length) {
        preview.toggleClass("dashed", e.target.checked);
      }
    });
  }
}
