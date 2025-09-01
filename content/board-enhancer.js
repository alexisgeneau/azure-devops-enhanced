// Board Enhancer Content Script
class BoardEnhancer {
  constructor() {
    this.selectedTickets = new Set();
    this.config = {};
    this.observer = null;
    this.init();
  }

  async init() {
    try {
      // Get configuration
      const response = await chrome.runtime.sendMessage({ action: 'getConfig' });
      if (response.success) {
        this.config = response.data;
      }

      // Wait for page to load completely
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.setupBoardEnhancements());
      } else {
        this.setupBoardEnhancements();
      }

      // Listen for configuration updates
      chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'configUpdated') {
          this.config = request.config;
          this.refreshEnhancements();
        }
      });

    } catch (error) {
      console.error('Board Enhancer initialization error:', error);
    }
  }

  setupBoardEnhancements() {
    // Add toolbar with changelog generation
    this.addToolbar();

    // Add checkboxes to existing work items
    this.addCheckboxesToWorkItems();

    // Setup observer for dynamically loaded content
    this.setupMutationObserver();

  }

  addToolbar() {
    // Try to integrate into Azure DevOps native command bar
    const commandBarGroup = document.querySelector('.bolt-header-commandbar-button-group');
    const viewAsBacklogBtn = document.getElementById('__bolt-view-as-backlog');

    if (commandBarGroup && viewAsBacklogBtn && !document.getElementById('ado-changelog-btn')) {
      this.createNativeStyleButton(commandBarGroup, viewAsBacklogBtn);
      return;
    }

    // Fallback to floating toolbar if native integration fails
    this.createFloatingToolbar();
  }

  createNativeStyleButton(commandBarGroup, viewAsBacklogBtn) {
    // Create main changelog button with Azure DevOps native styling
    const changelogBtn = document.createElement('a');
    changelogBtn.id = 'ado-changelog-btn';
    changelogBtn.className = 'bolt-header-command-item-button bolt-button bolt-link-button bolt-icon-button enabled bolt-focus-treatment';
    changelogBtn.setAttribute('role', 'menuitem');
    changelogBtn.setAttribute('tabindex', '0');
    changelogBtn.setAttribute('data-is-focusable', 'true');
    changelogBtn.style.cursor = 'pointer';

    changelogBtn.innerHTML = `
      <span class="fluent-icons-enabled">
        <span aria-hidden="true" class="left-icon flex-noshrink fabric-icon ms-Icon--DocumentSet medium"></span>
      </span>
      <span class="bolt-button-text body-m">Generate Changelog (<span id="selected-count">0</span>)</span>
    `;

    // Insert before "View as backlog" button
    commandBarGroup.insertBefore(changelogBtn, viewAsBacklogBtn);

    // Initially disable the button
    this.updateNativeButtonState(changelogBtn, 0);

    // Add event listener
    changelogBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (this.selectedTickets.size > 0) {
        this.generateChangelog();
      }
    });

    // Create additional utility buttons (Select All, Clear)
    this.createUtilityButtons(commandBarGroup, changelogBtn);

  }

  createUtilityButtons(commandBarGroup, changelogBtn) {
    // Filter Non-Deployed button
    const filterBtn = document.createElement('a');
    filterBtn.id = 'ado-filter-btn';
    filterBtn.className = 'bolt-header-command-item-button bolt-button bolt-link-button bolt-icon-button enabled bolt-focus-treatment';
    filterBtn.setAttribute('role', 'menuitem');
    filterBtn.setAttribute('tabindex', '0');
    filterBtn.setAttribute('title', 'Show Only Non-Deployed Items');
    filterBtn.style.cursor = 'pointer';

    filterBtn.innerHTML = `
      <span class="fluent-icons-enabled">
        <span aria-hidden="true" class="left-icon flex-noshrink fabric-icon ms-Icon--Filter medium"></span>
      </span>
      <span class="bolt-button-text body-m">Show Non-Deployed</span>
    `;

    // Select All button
    const selectAllBtn = document.createElement('a');
    selectAllBtn.id = 'ado-select-all-btn';
    selectAllBtn.className = 'bolt-header-command-item-button bolt-button bolt-link-button bolt-icon-button enabled bolt-focus-treatment';
    selectAllBtn.setAttribute('role', 'menuitem');
    selectAllBtn.setAttribute('tabindex', '0');
    selectAllBtn.setAttribute('title', 'Select All Visible Items');
    selectAllBtn.style.cursor = 'pointer';

    selectAllBtn.innerHTML = `
      <span class="fluent-icons-enabled">
        <span aria-hidden="true" class="left-icon flex-noshrink fabric-icon ms-Icon--SelectAll medium"></span>
      </span>
      <span class="bolt-button-text body-m">Select All</span>
    `;

    // Clear Selection button
    const clearBtn = document.createElement('a');
    clearBtn.id = 'ado-clear-btn';
    clearBtn.className = 'bolt-header-command-item-button bolt-button bolt-link-button bolt-icon-button enabled bolt-focus-treatment';
    clearBtn.setAttribute('role', 'menuitem');
    clearBtn.setAttribute('tabindex', '0');
    clearBtn.setAttribute('title', 'Clear Selection');
    clearBtn.style.cursor = 'pointer';
    clearBtn.style.display = 'none'; // Initially hidden

    clearBtn.innerHTML = `
      <span class="fluent-icons-enabled">
        <span aria-hidden="true" class="left-icon flex-noshrink fabric-icon ms-Icon--Clear medium"></span>
      </span>
      <span class="bolt-button-text body-m">Clear</span>
    `;

    // Bulk Add to Deployment button
    const bulkAddBtn = document.createElement('a');
    bulkAddBtn.id = 'ado-bulk-add-btn';
    bulkAddBtn.className = 'bolt-header-command-item-button bolt-button bolt-link-button bolt-icon-button enabled bolt-focus-treatment';
    bulkAddBtn.setAttribute('role', 'menuitem');
    bulkAddBtn.setAttribute('tabindex', '0');
    bulkAddBtn.setAttribute('title', 'Add Selected Items to Deployment');
    bulkAddBtn.style.cursor = 'pointer';
    bulkAddBtn.style.display = 'none'; // Initially hidden

    bulkAddBtn.innerHTML = `
      <span class="fluent-icons-enabled">
        <span aria-hidden="true" class="left-icon flex-noshrink fabric-icon ms-Icon--Add medium"></span>
      </span>
      <span class="bolt-button-text body-m">Add to Deployment</span>
    `;

    // Insert buttons
    commandBarGroup.insertBefore(filterBtn, changelogBtn);
    commandBarGroup.insertBefore(selectAllBtn, changelogBtn);
    commandBarGroup.insertBefore(clearBtn, changelogBtn);
    commandBarGroup.insertBefore(bulkAddBtn, changelogBtn);

    // Add event listeners
    filterBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.toggleNonDeployedFilter();
    });

    selectAllBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.selectAllVisible();
    });

    clearBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.clearSelection();
    });

    bulkAddBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.showBulkAddModal();
    });
  }

  updateNativeButtonState(button, count) {
    const countSpan = button.querySelector('#selected-count');
    if (countSpan) {
      countSpan.textContent = count;
    }

    if (count === 0) {
      button.style.opacity = '0.6';
      button.style.pointerEvents = 'none';
      button.setAttribute('aria-disabled', 'true');
    } else {
      button.style.opacity = '1';
      button.style.pointerEvents = 'auto';
      button.setAttribute('aria-disabled', 'false');
    }
  }

  createFloatingToolbar() {

    const toolbar = document.createElement('div');
    toolbar.id = 'ado-enhanced-toolbar';
    toolbar.className = 'ado-enhanced-toolbar floating-toolbar';
    toolbar.innerHTML = `
      <div class="toolbar-section">
        <button id="filter-non-deployed-btn" class="toolbar-btn">
          <span class="icon">🔍</span>
          Show Non-Deployed
        </button>
        <button id="generate-changelog-btn" class="toolbar-btn" disabled>
          <span class="icon">📋</span>
          Generate Changelog (<span id="selected-count">0</span>)
        </button>
        <button id="select-all-btn" class="toolbar-btn">
          <span class="icon">☑️</span>
          Select All Visible
        </button>
        <button id="clear-selection-btn" class="toolbar-btn" style="display: none;">
          <span class="icon">🗑️</span>
          Clear Selection
        </button>
        <button id="bulk-add-deployment-btn" class="toolbar-btn" style="display: none;">
          <span class="icon">➕</span>
          Add to Deployment
        </button>
      </div>
    `;

    // Style the floating toolbar
    toolbar.style.cssText = `
      position: fixed;
      top: 80px;
      right: 20px;
      z-index: 1000;
      background: white;
      border: 1px solid #ddd;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.2);
      padding: 8px;
      display: flex;
      gap: 8px;
    `;

    // Style the buttons
    const buttonStyle = `
      background: #0078d4;
      color: white;
      border: none;
      border-radius: 4px;
      padding: 8px 12px;
      font-size: 12px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
      transition: background 0.2s ease;
    `;

    document.body.appendChild(toolbar);

    // Apply styles to buttons
    toolbar.querySelectorAll('.toolbar-btn').forEach(btn => {
      btn.style.cssText = buttonStyle;
      btn.addEventListener('mouseover', () => {
        if (!btn.disabled) btn.style.background = '#106ebe';
      });
      btn.addEventListener('mouseout', () => {
        btn.style.background = btn.disabled ? '#6c757d' : '#0078d4';
      });
    });

    // Set disabled button style
    const generateBtn = toolbar.querySelector('#generate-changelog-btn');
    generateBtn.style.background = '#6c757d';
    generateBtn.style.cursor = 'not-allowed';


    // Add event listeners
    document.getElementById('filter-non-deployed-btn').addEventListener('click', () => this.toggleNonDeployedFilter());
    document.getElementById('generate-changelog-btn').addEventListener('click', () => this.generateChangelog());
    document.getElementById('select-all-btn').addEventListener('click', () => this.selectAllVisible());
    document.getElementById('clear-selection-btn').addEventListener('click', () => this.clearSelection());
    document.getElementById('bulk-add-deployment-btn').addEventListener('click', () => this.showBulkAddModal());

    // Initially hide the clear button
    const clearBtn = document.getElementById('clear-selection-btn');
    if (clearBtn) {
      clearBtn.style.display = 'none';
    }
  }

  addCheckboxesToWorkItems() {

    // Add checkboxes to cards
    const cards = document.querySelectorAll('.wit-card[data-itemid]:not(.ado-enhanced)');
    cards.forEach((card, index) => {
      this.addCheckboxToCard(card);
    });

    // Add checkboxes to tasks in expanded cards
    const tasks = document.querySelectorAll('.annotation-row[data-itemid]:not(.ado-enhanced)');
    tasks.forEach((task, index) => {
      this.addCheckboxToTask(task);
    });

    // Also try alternative selectors for tasks (tr elements)
    const taskRows = document.querySelectorAll('tr[data-itemid]:not(.ado-enhanced)');
    taskRows.forEach((taskRow, index) => {
      this.addCheckboxToTaskRow(taskRow);
    });
  }

  addCheckboxToCard(card) {
    const workItemId = card.getAttribute('data-itemid');
    if (!workItemId) {
      return;
    }


    const checkbox = document.createElement('div');
    checkbox.className = 'ado-changelog-checkbox ado-card-checkbox';
    checkbox.setAttribute('data-workitem-id', workItemId);
    checkbox.innerHTML = `
      <input type="checkbox" id="ado-checkbox-${workItemId}" data-work-item-id="${workItemId}" style="display: none;">
      <div class="ado-checkbox-visual" title="Azure DevOps Enhanced - Changelog Selection - Click to select for changelog"></div>
    `;

    // Position checkbox on top-right of card with distinctive styling
    checkbox.style.cssText = `
      position: absolute;
      top: 6px;
      right: 6px;
      z-index: 1000;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.9);
      border-radius: 6px;
      padding: 2px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.3);
    `;

    const visual = checkbox.querySelector('.ado-checkbox-visual');
    visual.style.cssText = `
      width: 20px;
      height: 20px;
      border: 3px solid #ff6b35;
      border-radius: 4px;
      background: white;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
      font-size: 14px;
      font-weight: bold;
      color: white;
    `;

    // Make card relatively positioned and ensure it's visible
    card.style.position = 'relative';

    // Find a good container within the card
    const cardContent = card.querySelector('.wit-card-content') ||
      card.querySelector('.card-content') ||
      card.querySelector('.wit-card-header') ||
      card;

    cardContent.appendChild(checkbox);
    card.classList.add('ado-enhanced');


    // Add click handler
    checkbox.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleWorkItemSelection(workItemId, checkbox);
    });
  }

  addCheckboxToTask(task) {
    const workItemId = task.getAttribute('data-itemid');
    if (!workItemId) {
      return;
    }


    const checkbox = document.createElement('div');
    checkbox.className = 'ado-changelog-checkbox ado-task-checkbox';
    checkbox.setAttribute('data-workitem-id', workItemId);
    checkbox.innerHTML = `
      <input type="checkbox" id="ado-checkbox-task-${workItemId}" data-work-item-id="${workItemId}" style="display: none;">
      <div class="ado-checkbox-visual" title="Azure DevOps Enhanced - Changelog Selection - Click to select for changelog"></div>
    `;

    // Position checkbox on the right side of task row with distinctive styling
    checkbox.style.cssText = `
      position: absolute;
      top: 50%;
      right: 12px;
      transform: translateY(-50%);
      z-index: 1000;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.9);
      border-radius: 4px;
      padding: 1px;
      box-shadow: 0 1px 6px rgba(0,0,0,0.2);
    `;

    const visual = checkbox.querySelector('.ado-checkbox-visual');
    visual.style.cssText = `
      width: 18px;
      height: 18px;
      border: 2px solid #ff6b35;
      border-radius: 3px;
      background: white;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
      font-size: 12px;
      font-weight: bold;
      color: white;
    `;

    // Find cell content to position relatively
    const cellContent = task.querySelector('.bolt-list-cell-content') ||
      task.querySelector('td') ||
      task;

    if (cellContent) {
      cellContent.style.position = 'relative';
      cellContent.appendChild(checkbox);
      task.classList.add('ado-enhanced');


      // Add click handler
      checkbox.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggleWorkItemSelection(workItemId, checkbox);
      });
    } else {
    }
  }

  addCheckboxToTaskRow(taskRow) {
    const workItemId = taskRow.getAttribute('data-itemid');
    if (!workItemId) {
      return;
    }


    const checkbox = document.createElement('div');
    checkbox.className = 'ado-changelog-checkbox ado-taskrow-checkbox';
    checkbox.setAttribute('data-workitem-id', workItemId);
    checkbox.innerHTML = `
      <input type="checkbox" id="ado-checkbox-row-${workItemId}" data-work-item-id="${workItemId}" style="display: none;">
      <div class="ado-checkbox-visual" title="Azure DevOps Enhanced - Changelog Selection - Click to select for changelog"></div>
    `;

    // Position checkbox in the task row
    checkbox.style.cssText = `
      position: absolute;
      top: 50%;
      right: 8px;
      transform: translateY(-50%);
      z-index: 1000;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.95);
      border-radius: 4px;
      padding: 1px;
      box-shadow: 0 1px 6px rgba(0,0,0,0.25);
    `;

    const visual = checkbox.querySelector('.ado-checkbox-visual');
    visual.style.cssText = `
      width: 16px;
      height: 16px;
      border: 2px solid #ff6b35;
      border-radius: 3px;
      background: white;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
      font-size: 11px;
      font-weight: bold;
      color: white;
    `;

    // Make task row relatively positioned
    taskRow.style.position = 'relative';
    taskRow.appendChild(checkbox);
    taskRow.classList.add('ado-enhanced');


    // Add click handler
    checkbox.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleWorkItemSelection(workItemId, checkbox);
    });
  }

  toggleWorkItemSelection(workItemId, checkbox) {
    const visual = checkbox.querySelector('.ado-checkbox-visual');
    const isSelected = this.selectedTickets.has(workItemId);


    if (isSelected) {
      this.selectedTickets.delete(workItemId);
      visual.innerHTML = '';
      visual.style.background = 'white';
      visual.style.borderColor = '#ff6b35';
    } else {
      this.selectedTickets.add(workItemId);
      visual.innerHTML = '✓';
      visual.style.background = '#ff6b35';
      visual.style.color = 'white';
      visual.style.fontSize = checkbox.classList.contains('ado-taskrow-checkbox') ? '11px' : '12px';
      visual.style.fontWeight = 'bold';
    }

    this.updateToolbarState();
  }

  extractWorkItemId(element) {
    // Try multiple methods to extract work item ID
    let id = element.getAttribute('data-id') ||
      element.getAttribute('data-item-id') ||
      element.getAttribute('data-work-item-id');

    if (!id) {
      // Look for ID in child elements
      const idElement = element.querySelector('[data-id], [data-item-id], [data-work-item-id]');
      if (idElement) {
        id = idElement.getAttribute('data-id') ||
          idElement.getAttribute('data-item-id') ||
          idElement.getAttribute('data-work-item-id');
      }
    }

    if (!id) {
      // Try to extract from URL or text content
      const linkElement = element.querySelector('a[href*="_workitems/edit/"]');
      if (linkElement) {
        const match = linkElement.href.match(/edit\/(\d+)/);
        if (match) {
          id = match[1];
        }
      }
    }

    if (!id) {
      // Look for work item number in text content
      const text = element.textContent || '';
      const match = text.match(/\b(\d{4,6})\b/);
      if (match) {
        id = match[1];
      }
    }

    return id;
  }

  handleCheckboxChange(checkbox) {
    const workItemId = checkbox.getAttribute('data-work-item-id');
    const isChecked = checkbox.checked;

    if (isChecked) {
      this.selectedTickets.add(workItemId);
    } else {
      this.selectedTickets.delete(workItemId);
    }

    this.updateToolbarState();
  }

  updateToolbarState() {
    const count = this.selectedTickets.size;

    // Update native Azure DevOps style button
    const nativeBtn = document.getElementById('ado-changelog-btn');
    if (nativeBtn) {
      this.updateNativeButtonState(nativeBtn, count);
      this.updateClearButtonVisibility(count);
      this.updateBulkAddButtonVisibility(count);
      return;
    }

    // Fallback to floating toolbar
    const generateBtn = document.getElementById('generate-changelog-btn');
    const countElement = document.getElementById('selected-count');

    if (generateBtn && countElement) {
      countElement.textContent = count;
      generateBtn.disabled = count === 0;

      if (count === 0) {
        generateBtn.style.background = '#6c757d';
        generateBtn.style.cursor = 'not-allowed';
      } else {
        generateBtn.style.background = '#0078d4';
        generateBtn.style.cursor = 'pointer';
      }
    }

    // Update clear button visibility for floating toolbar
    this.updateClearButtonVisibility(count);
    this.updateBulkAddButtonVisibility(count);
  }

  updateClearButtonVisibility(count) {
    // Handle native Azure DevOps style clear button
    const nativeClearBtn = document.getElementById('ado-clear-btn');
    if (nativeClearBtn) {
      if (count === 0) {
        nativeClearBtn.style.display = 'none';
      } else {
        nativeClearBtn.style.display = '';
      }
    }

    // Handle floating toolbar clear button
    const floatingClearBtn = document.getElementById('clear-selection-btn');
    if (floatingClearBtn) {
      if (count === 0) {
        floatingClearBtn.style.display = 'none';
      } else {
        floatingClearBtn.style.display = '';
      }
    }
  }

  updateBulkAddButtonVisibility(count) {
    // Handle native Azure DevOps style bulk add button
    const nativeBulkAddBtn = document.getElementById('ado-bulk-add-btn');
    if (nativeBulkAddBtn) {
      if (count === 0) {
        nativeBulkAddBtn.style.display = 'none';
      } else {
        nativeBulkAddBtn.style.display = '';
      }
    }

    // Handle floating toolbar bulk add button
    const floatingBulkAddBtn = document.getElementById('bulk-add-deployment-btn');
    if (floatingBulkAddBtn) {
      if (count === 0) {
        floatingBulkAddBtn.style.display = 'none';
      } else {
        floatingBulkAddBtn.style.display = '';
      }
    }
  }

  async generateChangelog() {
    if (this.selectedTickets.size === 0) {
      alert('Please select at least one work item.');
      return;
    }

    try {
      // Collect detailed information about selected tickets
      const tickets = [];

      for (const ticketId of this.selectedTickets) {
        const ticketInfo = await this.getWorkItemInfo(ticketId);
        if (ticketInfo) {
          tickets.push(ticketInfo);
        }
      }

      // Generate changelog
      const response = await chrome.runtime.sendMessage({
        action: 'generateChangelog',
        tickets: tickets
      });

      if (response.success) {
        this.showChangelogModal(response.data);
      } else {
        alert('Error generating changelog: ' + response.error);
      }

    } catch (error) {
      console.error('Error generating changelog:', error);
      alert('Error generating changelog. Please try again.');
    }
  }

  async getWorkItemInfo(workItemId) {
    // Try to get info from DOM first - look for the card with matching data-itemid
    const workItemElement = document.querySelector(`[data-itemid="${workItemId}"]`);


    if (workItemElement) {
      // Extract type from aria-label of the work item type icon
      const typeIconElement = workItemElement.querySelector('.rhythm-horizontal-8 span[aria-label]');
      const type = typeIconElement ? typeIconElement.getAttribute('aria-label') : 'Unknown';

      // Extract title from multiple possible selectors
      const titleElement = workItemElement.querySelector('.title-text.word-break') ||
        workItemElement.querySelector('.text-ellipsis[href*="_workitems/edit/"]') ||
        workItemElement.querySelector('a[href*="_workitems/edit/"]');
      const title = titleElement ? titleElement.textContent.trim() : `Work Item ${workItemId}`;

      // Extract assignee information
      const assigneeElement = workItemElement.querySelector('.identity-display-name span');
      const assignee = assigneeElement ? assigneeElement.textContent.trim() : 'Unassigned';

      // Extract state information
      const stateElement = workItemElement.querySelector('.work-item-state-name span');
      const state = stateElement ? stateElement.textContent.trim() : 'Unknown';

      // Extract parent information if available
      const parentElement = workItemElement.querySelector('.field-container .value a .value');
      const parent = parentElement ? parentElement.textContent.trim() : null;


      return {
        id: workItemId,
        title: title,
        type: type,
        assignee: assignee,
        state: state,
        parent: parent
      };
    }

    return {
      id: workItemId,
      title: `Work Item ${workItemId}`,
      type: 'Unknown',
      assignee: 'Unassigned',
      state: 'Unknown',
      parent: null
    };
  }

  extractWorkItemType(typeElement) {
    if (!typeElement) return null;

    // Check for type in class names
    const classList = Array.from(typeElement.classList);
    for (const className of classList) {
      if (className.includes('user-story') || className.includes('userstory')) return 'User Story';
      if (className.includes('feature')) return 'Feature';
      if (className.includes('task')) return 'Task';
      if (className.includes('bug')) return 'Bug';
      if (className.includes('epic')) return 'Epic';
    }

    // Check for type in attributes or text content
    const title = typeElement.title || typeElement.textContent;
    if (title) {
      if (title.toLowerCase().includes('user story')) return 'User Story';
      if (title.toLowerCase().includes('feature')) return 'Feature';
      if (title.toLowerCase().includes('task')) return 'Task';
      if (title.toLowerCase().includes('bug')) return 'Bug';
      if (title.toLowerCase().includes('epic')) return 'Epic';
    }

    return null;
  }

  showChangelogModal(changelog) {
    const modal = document.createElement('div');
    modal.className = 'ado-enhanced-modal';
    modal.innerHTML = `
      <div class="modal-content">
        <div class="modal-header">
          <h3>Generated Changelog</h3>
          <button class="close-btn">&times;</button>
        </div>
        <div class="modal-body">
          <textarea id="changelog-content" readonly>${changelog}</textarea>
          <div class="modal-actions">
            <button id="copy-changelog-btn" class="btn btn-primary">Copy to Clipboard</button>
            <button id="copy-rich-text-btn" class="btn btn-secondary">Copy as Rich Text</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // Event listeners
    modal.querySelector('.close-btn').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });

    document.getElementById('copy-changelog-btn').addEventListener('click', () => {
      navigator.clipboard.writeText(changelog);
      alert('📄 Plain text changelog copied to clipboard!');
    });

    document.getElementById('copy-rich-text-btn').addEventListener('click', () => {
      this.copyAsRichText(changelog);
    });
  }

  copyAsRichText(changelog) {
    // Try modern clipboard API first
    if (navigator.clipboard && navigator.clipboard.write) {
      this.copyWithModernAPI(changelog);
    } else {
      this.copyWithLegacyMethod(changelog);
    }
  }

  async copyWithModernAPI(changelog) {
    try {

      // Create Teams-optimized HTML (RTF not supported by Chrome)
      const teamsHTML = this.createTeamsHTML(changelog);

      // Create plain text with emojis
      const teamsPlain = changelog
        .replace(/\[Bug\]/g, '🔴 [Bug]')
        .replace(/\[Task\]/g, '✅ [Task]')
        .replace(/\[User Story\]/g, '📋 [User Story]')
        .replace(/\[Feature\]/g, '🚀 [Feature]')
        .replace(/\[Epic\]/g, '⭐ [Epic]')
        .replace(/\[PBI Dev\]/g, '💻 [PBI Dev]');


      // Use ONLY supported formats: text/html and text/plain
      const htmlBlob = new Blob([teamsHTML], { type: 'text/html' });
      const plainBlob = new Blob([teamsPlain], { type: 'text/plain' });


      const clipboardItem = new ClipboardItem({
        'text/html': htmlBlob,
        'text/plain': plainBlob
      });

      await navigator.clipboard.write([clipboardItem]);
      alert('✅ Rich text copied! Paste in Teams to see colors and emojis.');

    } catch (error) {
      console.error('Modern clipboard API failed:', error);
      alert('⚠️ Modern clipboard failed: ' + error.message + ' - Trying legacy method...');
      this.copyWithLegacyMethod(changelog);
    }
  }

  createTeamsHTML(changelog) {

    // Convert the changelog to HTML with proper anchor tags for clickable links
    let html = changelog
      // CRITICAL FIX: Convert markdown links [28813](url) to HTML anchor tags - make ticket numbers clickable
      .replace(/\[(\d+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" style="color: #0078d4; text-decoration: none; font-weight: bold;">$1</a>')
      // Add color styling for work item types
      .replace(/\[Bug\]/g, '<span style="background-color: #ffebee; color: #d32f2f; padding: 2px 6px; border-radius: 3px; font-weight: bold;">🔴 [Bug]</span>')
      .replace(/\[Task\]/g, '<span style="background-color: #e8f5e8; color: #388e3c; padding: 2px 6px; border-radius: 3px; font-weight: bold;">✅ [Task]</span>')
      .replace(/\[User Story\]/g, '<span style="background-color: #fff3e0; color: #f57c00; padding: 2px 6px; border-radius: 3px; font-weight: bold;">📋 [User Story]</span>')
      .replace(/\[Feature\]/g, '<span style="background-color: #f3e5f5; color: #7b1fa2; padding: 2px 6px; border-radius: 3px; font-weight: bold;">🚀 [Feature]</span>')
      .replace(/\[Epic\]/g, '<span style="background-color: #e1f5fe; color: #0288d1; padding: 2px 6px; border-radius: 3px; font-weight: bold;">⭐ [Epic]</span>')
      .replace(/\[PBI Dev\]/g, '<span style="background-color: #f1f8e9; color: #689f38; padding: 2px 6px; border-radius: 3px; font-weight: bold;">💻 [PBI Dev]</span>')
      // Convert line breaks to HTML
      .replace(/\n/g, '<br>');


    // Wrap in a div with Teams-friendly styling
    return `<div style="font-family: 'Segoe UI', Arial, sans-serif; font-size: 14px; line-height: 1.4; color: #333;">
${html}
</div>`;
  }

  // Create RTF content for proper rich text formatting in Teams
  createRTFContent(changelog) {
    // RTF header with font table and color table for Teams compatibility
    let rtf = `{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0\\fswiss\\fcharset0 Segoe UI;}}
{\\colortbl;\\red211\\green47\\blue47;\\red56\\green142\\blue60;\\red245\\green124\\blue0;\\red123\\green31\\blue162;\\red2\\green136\\blue209;\\red104\\green159\\blue56;}
\\f0\\fs22 `;

    // Process each line of the changelog with proper RTF formatting
    const lines = changelog.split('\n');

    for (const line of lines) {
      if (line.trim()) {
        if (line.includes('[Bug]')) {
          rtf += `\\cf1\\highlight2 🔴 ${line.replace(/\\*\\*\\[Bug\\]\\*\\*/, '[Bug]')}\\cf0\\highlight0\\line `;
        } else if (line.includes('[Task]')) {
          rtf += `\\cf2\\highlight3 ✅ ${line.replace(/\\*\\*\\[Task\\]\\*\\*/, '[Task]')}\\cf0\\highlight0\\line `;
        } else if (line.includes('[User Story]')) {
          rtf += `\\cf3\\highlight4 📋 ${line.replace(/\\*\\*\\[User Story\\]\\*\\*/, '[User Story]')}\\cf0\\highlight0\\line `;
        } else if (line.includes('[Feature]')) {
          rtf += `\\cf4\\highlight5 🚀 ${line.replace(/\\*\\*\\[Feature\\]\\*\\*/, '[Feature]')}\\cf0\\highlight0\\line `;
        } else if (line.includes('[Epic]')) {
          rtf += `\\cf5\\highlight6 ⭐ ${line.replace(/\\*\\*\\[Epic\\]\\*\\*/, '[Epic]')}\\cf0\\highlight0\\line `;
        } else if (line.includes('[PBI Dev]')) {
          rtf += `\\cf6\\highlight7 💻 ${line.replace(/\\*\\*\\[PBI Dev\\]\\*\\*/, '[PBI Dev]')}\\cf0\\highlight0\\line `;
        } else {
          rtf += `${line}\\line `;
        }
      } else {
        rtf += `\\line `;
      }
    }

    rtf += '}';
    return rtf;
  }

  copyWithLegacyMethod(changelog) {

    // Create a temporary div with rich text formatting
    const tempDiv = document.createElement('div');

    // Create rich HTML with enhanced styling and colors (same as modern API)
    let htmlContent = changelog
      // Headers with distinctive styling
      .replace(/## (.*?)(\n|$)/g, '<h2 style="font-size: 20px; font-weight: bold; margin: 20px 0 15px 0; color: #0078d4; border-bottom: 2px solid #0078d4; padding-bottom: 5px;">$1</h2>')
      .replace(/### (.*?)(\n|$)/g, '<h3 style="font-size: 16px; font-weight: bold; margin: 15px 0 10px 0; color: #005a9e; background: #f0f6ff; padding: 8px 12px; border-left: 4px solid #0078d4;">$1</h3>')
      // Work item types with color coding
      .replace(/\*\*\[Bug\]\*\*/g, '<span style="background: #ffebee; color: #c62828; padding: 4px 8px; border-radius: 4px; font-weight: bold; border: 1px solid #ef5350;">[Bug]</span>')
      .replace(/\*\*\[Task\]\*\*/g, '<span style="background: #e8f5e8; color: #2e7d32; padding: 4px 8px; border-radius: 4px; font-weight: bold; border: 1px solid #4caf50;">[Task]</span>')
      .replace(/\*\*\[User Story\]\*\*/g, '<span style="background: #fff3e0; color: #ef6c00; padding: 4px 8px; border-radius: 4px; font-weight: bold; border: 1px solid #ff9800;">[User Story]</span>')
      .replace(/\*\*\[Feature\]\*\*/g, '<span style="background: #f3e5f5; color: #7b1fa2; padding: 4px 8px; border-radius: 4px; font-weight: bold; border: 1px solid #9c27b0;">[Feature]</span>')
      .replace(/\*\*\[Epic\]\*\*/g, '<span style="background: #e1f5fe; color: #0277bd; padding: 4px 8px; border-radius: 4px; font-weight: bold; border: 1px solid #03a9f4;">[Epic]</span>')
      // Other bold text
      .replace(/\*\*(.*?)\*\*/g, '<strong style="color: #333;">$1</strong>')
      // Bullet points with enhanced styling
      .replace(/- (.*?)(\n|$)/g, '<div style="margin: 6px 0; padding-left: 20px; position: relative;"><span style="position: absolute; left: 0; color: #0078d4; font-weight: bold;">•</span> $1</div>')
      // Line breaks
      .replace(/\n\n/g, '<div style="margin: 15px 0;"></div>')
      .replace(/\n/g, '<br>');


    tempDiv.innerHTML = `
      <div style="font-family: 'Segoe UI', 'Calibri', 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; font-size: 14px; max-width: 800px; background: #ffffff; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
        ${htmlContent}
      </div>
    `;

    tempDiv.style.position = 'absolute';
    tempDiv.style.left = '-9999px';
    tempDiv.style.top = '-9999px';
    tempDiv.style.width = '800px';
    tempDiv.style.whiteSpace = 'normal';
    document.body.appendChild(tempDiv);

    // Select and copy
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(tempDiv);
    selection.removeAllRanges();
    selection.addRange(range);

    try {
      const success = document.execCommand('copy');

      if (success) {
        alert('✅ Rich text copied (Legacy)! Paste in Word/Outlook to see colors and formatting.');
      } else {
        alert('❌ Copy failed. Please try the regular text copy button.');
      }
    } catch (error) {
      console.error('Legacy copy error:', error);
      alert('❌ Error copying rich text. Please use the regular copy button.');
    }

    document.body.removeChild(tempDiv);
    selection.removeAllRanges();
  }

  isElementVisible(element) {
    if (!element) return false;

    // Find the parent work item element
    const workItem = element.closest('.wit-card, .annotation-row, tr[data-itemid]');
    if (!workItem) return false;

    // Check if element is in DOM and not hidden
    if (!workItem.isConnected) return false;

    // Check computed styles for visibility
    const computedStyle = window.getComputedStyle(workItem);
    if (computedStyle.display === 'none' ||
        computedStyle.visibility === 'hidden' ||
        computedStyle.opacity === '0') {
      return false;
    }

    // Check if element has dimensions (not collapsed)
    const rect = workItem.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return false;
    }

    // Check if element is actually visible in the viewport area (not necessarily in viewport)
    // This helps detect elements that are rendered but positioned off-screen
    if (rect.top < -10000 || rect.left < -10000) {
      return false;
    }

    // Additional check: see if parent containers are visible
    let parent = workItem.parentElement;
    while (parent && parent !== document.body) {
      const parentStyle = window.getComputedStyle(parent);
      if (parentStyle.display === 'none' || parentStyle.visibility === 'hidden') {
        return false;
      }
      parent = parent.parentElement;
    }

    return true;
  }

  selectAllVisible() {
    const checkboxes = document.querySelectorAll('.ado-changelog-checkbox');
    let visibleCount = 0;
    let selectedCount = 0;

    checkboxes.forEach(checkbox => {
      // Check if the checkbox and its parent work item are actually visible
      if (this.isElementVisible(checkbox)) {
        visibleCount++;
        const workItemId = checkbox.getAttribute('data-workitem-id');
        if (!this.selectedTickets.has(workItemId)) {
          this.toggleWorkItemSelection(workItemId, checkbox);
          selectedCount++;
        }
      }
    });

  }

  clearSelection() {
    const checkboxes = document.querySelectorAll('.ado-changelog-checkbox');
    checkboxes.forEach(checkbox => {
      const workItemId = checkbox.getAttribute('data-workitem-id');
      if (this.selectedTickets.has(workItemId)) {
        this.toggleWorkItemSelection(workItemId, checkbox);
      }
    });
  }

  setupMutationObserver() {
    this.observer = new MutationObserver((mutations) => {
      let shouldUpdateCheckboxes = false;

      mutations.forEach((mutation) => {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              // Check if new work items were added
              if (node.matches && (
                node.matches('.wit-card[data-itemid], .annotation-row[data-itemid]') ||
                node.querySelector('.wit-card[data-itemid], .annotation-row[data-itemid]')
              )) {
                shouldUpdateCheckboxes = true;
              }
            }
          });
        }
      });

      if (shouldUpdateCheckboxes) {
        // Debounce the update
        clearTimeout(this.updateTimeout);
        this.updateTimeout = setTimeout(() => {
          this.addCheckboxesToWorkItems();
        }, 500);
      }
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  refreshEnhancements() {
    // Remove existing enhancements
    const existingToolbar = document.getElementById('ado-enhanced-toolbar');
    if (existingToolbar) {
      existingToolbar.remove();
    }

    // Remove native style buttons
    const nativeButtons = document.querySelectorAll('#ado-changelog-btn, #ado-select-all-btn, #ado-clear-btn');
    nativeButtons.forEach(button => button.remove());

    const existingCheckboxes = document.querySelectorAll('.ado-changelog-checkbox');
    existingCheckboxes.forEach(checkbox => checkbox.remove());

    // Remove enhanced class to allow re-enhancement
    document.querySelectorAll('.ado-enhanced').forEach(element => {
      element.classList.remove('ado-enhanced');
    });

    // Clear selection
    this.selectedTickets.clear();

    // Re-setup enhancements
    this.setupBoardEnhancements();
  }

  async toggleNonDeployedFilter() {
    const filterBtn = document.getElementById('ado-filter-btn') || document.getElementById('filter-non-deployed-btn');
    if (!filterBtn) return;

    const isFiltered = filterBtn.dataset.filtered === 'true';

    if (isFiltered) {
      // Show all tickets
      this.showAllTickets();
      filterBtn.dataset.filtered = 'false';

      // Update button text
      const buttonText = filterBtn.querySelector('.bolt-button-text') || filterBtn.querySelector('.icon').nextSibling;
      if (buttonText) {
        if (filterBtn.id === 'ado-filter-btn') {
          buttonText.textContent = 'Show Non-Deployed';
        } else {
          buttonText.textContent = ' Show Non-Deployed';
        }
      }
    } else {
      // Filter to show only non-deployed tickets
      await this.filterNonDeployedTickets();
      filterBtn.dataset.filtered = 'true';

      // Update button text
      const buttonText = filterBtn.querySelector('.bolt-button-text') || filterBtn.querySelector('.icon').nextSibling;
      if (buttonText) {
        if (filterBtn.id === 'ado-filter-btn') {
          buttonText.textContent = 'Show All';
        } else {
          buttonText.textContent = ' Show All';
        }
      }
    }
  }

  async filterNonDeployedTickets() {
    if (!this.config.deploymentTicketUrl) {
      alert('Please configure the deployment ticket URL in the extension settings.');
      return;
    }

    try {
      // Get all work items on the board
      const workItems = document.querySelectorAll('.wit-card[data-itemid], .annotation-row[data-itemid], tr[data-itemid]');
      const deployedTickets = await this.getDeployedTickets();

      for (const item of workItems) {
        const itemId = item.getAttribute('data-itemid');
        if (itemId && deployedTickets.includes(itemId)) {
          // Hide deployed tickets
          item.style.display = 'none';
          item.classList.add('ado-filtered-out');
        }
      }

    } catch (error) {
      console.error('Error filtering tickets:', error);
      alert('Error filtering tickets. Please check your configuration.');
    }
  }

  showAllTickets() {
    const hiddenItems = document.querySelectorAll('.ado-filtered-out');
    for (const item of hiddenItems) {
      item.style.display = '';
      item.classList.remove('ado-filtered-out');
    }
  }

  async getDeployedTickets() {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'getDeploymentTicketContent',
        deploymentUrl: this.config.deploymentTicketUrl
      });

      if (response.success) {
        const content = response.data;
        const ticketIds = [];

        // Extract ticket IDs from the deployment ticket content
        const ticketRegex = /(?:href="[^"]*\/(\d+)"|\[(\d+)\]|#(\d+)|\b(\d{5,})\b)/g;
        let match;

        while ((match = ticketRegex.exec(content)) !== null) {
          const ticketId = match[1] || match[2] || match[3] || match[4];
          if (ticketId && !ticketIds.includes(ticketId)) {
            ticketIds.push(ticketId);
          }
        }

        return ticketIds;
      } else {
        throw new Error(response.error || 'Failed to get deployment ticket content');
      }
    } catch (error) {
      console.error('Error getting deployed tickets:', error);
      return [];
    }
  }

  async showBulkAddModal() {
    if (this.selectedTickets.size === 0) {
      alert('Please select at least one work item to add to deployment.');
      return;
    }

    if (!this.config.categories || this.config.categories.length === 0) {
      alert('Please configure deployment categories in the extension settings.');
      return;
    }

    // Create modal
    const modal = document.createElement('div');
    modal.className = 'ado-enhanced-modal';
    modal.innerHTML = `
      <div class="modal-content">
        <div class="modal-header">
          <h3>Add ${this.selectedTickets.size} Items to Deployment</h3>
          <button class="close-btn" id="bulk-close-btn">×</button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label for="bulk-category-select">Select Category:</label>
            <select id="bulk-category-select">
              <option value="">Select Category</option>
              ${this.config.categories.map(category => 
                `<option value="${category}">${category}</option>`
              ).join('')}
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary" id="bulk-cancel-btn">Cancel</button>
          <button class="btn btn-primary" id="bulk-add-btn">Add to Deployment</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // Event listeners
    const closeBtn = modal.querySelector('#bulk-close-btn');
    const cancelBtn = modal.querySelector('#bulk-cancel-btn');
    const addBtn = modal.querySelector('#bulk-add-btn');
    const categorySelect = modal.querySelector('#bulk-category-select');

    const closeModal = () => {
      document.body.removeChild(modal);
    };

    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);

    addBtn.addEventListener('click', async () => {
      const category = categorySelect.value;
      if (!category) {
        alert('Please select a category.');
        return;
      }

      try {
        addBtn.textContent = 'Adding...';
        addBtn.disabled = true;

        let successCount = 0;
        for (const ticketId of this.selectedTickets) {
          const response = await chrome.runtime.sendMessage({
            action: 'addToDeployment',
            workItemId: ticketId,
            category: category,
            deploymentUrl: this.config.deploymentTicketUrl
          });

          if (response.success) {
            successCount++;
          }
        }

        alert(`Successfully added ${successCount} out of ${this.selectedTickets.size} items to deployment.`);
        closeModal();

        // Clear selection
        this.clearSelection();

      } catch (error) {
        console.error('Error bulk adding to deployment:', error);
        alert('Error adding items to deployment. Please try again.');
      } finally {
        addBtn.textContent = 'Add to Deployment';
        addBtn.disabled = false;
      }
    });

    // Close modal when clicking outside
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeModal();
      }
    });
  }

  destroy() {
    if (this.observer) {
      this.observer.disconnect();
    }
  }
}

// Initialize board enhancer
const boardEnhancer = new BoardEnhancer();

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  boardEnhancer.destroy();
});
