---
layout: makerspace
title: Submit a Print Request
permalink: /submit/
---

<header class="makerspace-panel page-header-block">
  <span class="eyebrow">New job</span>
  <h1>Submit a Print Request</h1>
  <p class="lead">Upload an STL or 3MF, pick a stocked material and color, and an admin will accept or decline it before printing.</p>
  <div class="page-header-actions">
    <a class="makerspace-button" href="{{ '/' | relative_url }}">Home</a>
    <a class="makerspace-link-button" href="{{ '/requests/' | relative_url }}">Active requests</a>
  </div>
</header>

<section class="submit-section" aria-labelledby="submitSectionTitle">
  <div class="section-header">
    <div>
      <span class="eyebrow">Step 1</span>
      <h2 id="submitSectionTitle">Submit a print</h2>
    </div>
  </div>
  <div class="makerspace-panel form-page wide form-shell">
    <p id="welcomeUser">Sign in to start printing</p>
    <p class="section-note">
      Once a request is submitted, an admin will accept or decline it. Check its status on the Requests page.
    </p>

    <form id="requestForm" class="request-form">
      <div class="form-grid">
        <label class="field">
          Project name
          <input type="text" name="projectName" placeholder="Example: Robotics Battery Holder" required>
        </label>
        <label class="field">
          Material
          <select id="requestMaterial" name="material" required>
            <option value="PLA">PLA</option>
            <option value="PETG">PETG</option>
            <option value="SILK+">SILK+</option>
          </select>
        </label>
        <label class="field">
          Color
          <select id="requestColor" name="color" required>
            <option value="">Select a material first</option>
          </select>
          <span class="field-hint" id="requestColorHint">Color options come from what staff currently stock for the selected material.</span>
        </label>
        <label class="field">
          Needed by
          <input type="date" name="deadline" title="Optional">
          <span class="field-hint">Optional — leave blank if there isn’t a hard deadline.</span>
        </label>
        <div class="field field-full">
          <label for="requestDescription">Description</label>
          <textarea id="requestDescription" name="description" placeholder="Describe the part, tolerances, and any notes. Put dimensions here only if they aren’t already clear from the uploaded model file." required></textarea>
          <span class="field-hint">Dimensions should already be specified in your STL/3MF file — add size notes here only if needed.</span>
        </div>
        <label class="field field-full">
          Model file (STL or 3MF only)
          <input type="file" name="file" accept=".stl,.3mf" required>
        </label>
      </div>
      <div class="inline-note">
        Sign in with your school email before submitting. Files must be .stl or .3mf.
        After you submit, an admin will accept or decline your request.
      </div>
      <div id="requestAlert" class="alert" aria-live="polite"></div>
      <div class="form-actions">
        <button type="submit" class="makerspace-action-button">Submit print request</button>
      </div>
    </form>
  </div>
</section>

<section class="submit-section" aria-labelledby="inventorySectionTitle">
  <div class="section-header">
    <div>
      <span class="eyebrow">Filament</span>
      <h2 id="inventorySectionTitle">Inventory</h2>
    </div>
    <p>What’s out of stock right now, plus automatic notices when staff add colors or restock them.</p>
  </div>
  <div class="makerspace-panel form-page wide form-shell inventory-section-panel">
    <section class="out-of-stock-panel" id="outOfStockPanel" aria-labelledby="outOfStockTitle">
      <h3 class="out-of-stock-title" id="outOfStockTitle">Out of stock colors</h3>
      <p class="out-of-stock-note" id="outOfStockNote">
        These colors aren’t available right now, so they won’t appear in the color list above.
      </p>
      <div id="outOfStockList" class="out-of-stock-list"></div>
    </section>

    <section class="inventory-feed-panel" aria-labelledby="inventoryFeedTitle">
      <h3 class="inventory-feed-title" id="inventoryFeedTitle">Inventory updates</h3>
      <p class="inventory-feed-note">Automatic notices when staff add colors or mark them in or out of stock. Sign in to view.</p>
      <div id="inventoryFeed" class="inventory-feed"></div>
    </section>
  </div>
</section>
