// Work Item Enhancer Content Script
class WorkItemEnhancer {
  constructor() {
    this.config = {
      deploymentTicketUrl: '', // Fallback default
      categories: ['Bugfix', 'Feature', 'Hotfix', 'Configuration'] // Fallback categories
    };
    this.observer = null;
    this.contextValid = true;
    this.init();
  }

  isWorkItemPage() {
    const url = window.location.href;
    const urlParams = new URLSearchParams(window.location.search);
    
    // Check if we're on a work item page by various criteria
    const isDirectWorkItemPage = url.includes('/_workitems/edit/') || url.includes('/workitems/');
    const hasWorkItemParam = urlParams.has('workitem');
    const isWorkItemModal = url.includes('_boards/') && hasWorkItemParam;
    
    const isWorkItem = isDirectWorkItemPage || isWorkItemModal;
    
    return isWorkItem;
  }

  async init() {
    try {
      // Check if we're on a work item page before proceeding
      if (!this.isWorkItemPage()) {
        return;
      }

      // Test if extension context is valid
      await this.testExtensionContext();

      if (this.contextValid) {
        // Get configuration from extension
        const response = await chrome.runtime.sendMessage({ action: 'getConfig' });
        if (response && response.success) {
          this.config = { ...this.config, ...response.data };
        }
      }

      // Always setup enhancements, even without extension context
      // Wait for page to load
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.setupWorkItemEnhancements());
      } else {
        // Use a small delay to ensure DOM is fully rendered
        setTimeout(() => this.setupWorkItemEnhancements(), 100);
      }

      // Listen for configuration updates (only if context is valid)
      if (this.contextValid) {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
          if (request.action === 'configUpdated') {
            this.config = { ...this.config, ...request.config };
            this.refreshEnhancements();
          }
        });
      }

    } catch (error) {
      console.warn(' Extension context issue, running in fallback mode:', error);
      this.contextValid = false;
      // Still setup enhancements with fallback config
      setTimeout(() => this.setupWorkItemEnhancements(), 100);
    }
  }

  async testExtensionContext() {
    try {
      // Simple test to see if chrome.runtime is available
      if (!chrome.runtime || !chrome.runtime.sendMessage) {
        throw new Error('Chrome runtime not available');
      }

      // Test with a simple ping
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Context test timeout')), 1000);
        chrome.runtime.sendMessage({ action: 'ping' }, (response) => {
          clearTimeout(timeout);
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      });

      this.contextValid = true;
    } catch (error) {
      console.warn(' Extension context test failed:', error);
      this.contextValid = false;
    }
  }

  async safeRuntimeSendMessage(request) {
    try {
      // Test context before sending
      await this.testExtensionContext();
      
      if (!this.contextValid) {
        throw new Error('Extension context is invalid. Please refresh the page and try again.');
      }

      return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(request, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      });
    } catch (error) {
      if (error.message.includes('Extension context invalidated')) {
        throw new Error('Extension context invalidated. Please refresh the page and try again.');
      }
      throw error;
    }
  }

  async setupWorkItemEnhancements() {

    // Always try to add deployment button
    await this.addDeploymentTicketButton();

    // Always enhance branch creation
    this.enhanceBranchCreation();

    // Setup observer for dynamic content
    this.setupMutationObserver();
  }

  async addDeploymentTicketButton() {

    // Try multiple selectors to find the command bar
    const selectors = [
      '.work-item-header-command-bar',
      '.work-item-form-header .toolbar',
      '.work-item-header .toolbar',
      '.bolt-header-commandbar-button-group',
      '.work-item-header-command-bar--float',
      '.work-item-header-actions',
      '[class*="command-bar"]',
      '[class*="header-command"]'
    ];

    let headerActions = null;
    for (const selector of selectors) {
      headerActions = document.querySelector(selector);
      if (headerActions) {
        break;
      }
    }

    if (!headerActions) {
      // Retry after a delay for SPA page loads
      setTimeout(() => { this.addDeploymentTicketButton(); }, 1000);
      return;
    }

    if (document.getElementById('deployment-ticket-btn')) {
      return;
    }

    await this.insertDeploymentButton(headerActions);
  }

  async insertDeploymentButton(headerActions) {
    const workItemId = this.getWorkItemId();
    const workItemState = this.getWorkItemState();
    const workItemTitle = this.getWorkItemTitle();


    // Check if work item is already in deployment
    const alreadyInDeployment = await this.isWorkItemAlreadyInDeployment();

    // Check if button should be enabled
    const enabledStates = ['Merged', 'Testing', 'StagedForProduction', 'Done', 'Resolved', 'Active', 'New'];
    const hasConfig = this.config.categories && this.config.categories.length > 0;
    const isValidForAdd = enabledStates.includes(workItemState) && hasConfig && workItemId && !alreadyInDeployment;


    // Create button with Azure DevOps native styling
    const buttonContainer = document.createElement('div');
    buttonContainer.className = 'flex-noshrink bolt-header-command-item-button';
    
    // Determine button state and appearance
    let buttonClass, buttonTitle, buttonText, iconClass;
    
    if (alreadyInDeployment) {
      buttonClass = 'disabled';
      buttonTitle = 'Work item already added to deployment ticket';
      buttonText = '✓ Added to Deployment';
      iconClass = 'ms-Icon--CheckMark';
    } else if (isValidForAdd) {
      buttonClass = 'enabled';
      buttonTitle = 'Add to deployment ticket';
      buttonText = 'Add to Deployment';
      iconClass = 'ms-Icon--Rocket';
    } else {
      buttonClass = 'disabled';
      buttonTitle = this.getDisabledReason(workItemState);
      buttonText = 'Add to Deployment';
      iconClass = 'ms-Icon--Rocket';
    }
    
    buttonContainer.innerHTML = `
      <button 
        id="deployment-ticket-btn" 
        class="bolt-button bolt-icon-button ${buttonClass} bolt-focus-treatment"
        ${buttonClass === 'disabled' ? 'aria-disabled="true"' : ''}
        data-is-focusable="true"
        role="button"
        tabindex="-1"
        type="button"
        title="${buttonTitle}"
      >
        <span class="fluent-icons-enabled">
          <span aria-hidden="true" class="left-icon flex-noshrink fabric-icon ${iconClass} medium"></span>
        </span>
        <span class="bolt-button-text body-m">${buttonText}</span>
      </button>
      ${isValidForAdd ? this.createCategoryDropdown() : ''}
    `;

    // Insert before the "More actions" button with proper validation
    const moreActionsButton = headerActions.querySelector('.bolt-expandable-button, [aria-label*="More actions"], [title*="More actions"]');

    // Verify that the reference node is actually a child of headerActions
    if (moreActionsButton && headerActions.contains(moreActionsButton)) {
      try {
        headerActions.insertBefore(buttonContainer, moreActionsButton);
      } catch (error) {
        console.warn(' insertBefore failed, appending to end:', error);
        headerActions.appendChild(buttonContainer);
      }
    } else {
      // Fallback: append to the end
      headerActions.appendChild(buttonContainer);
    }

    if (isValidForAdd) {
      this.setupDeploymentTicketEvents();
    }

  }

  getWorkItemId() {
    // Method 1: Extract from URL path (/_workitems/edit/12345)
    const urlMatch = window.location.href.match(/edit\/(\d+)/);
    if (urlMatch) {
      return urlMatch[1];
    }

    // Method 2: Extract from URL parameters (?workitem=12345)
    const urlParams = new URLSearchParams(window.location.search);
    const workItemFromParams = urlParams.get('workitem');
    if (workItemFromParams) {
      return workItemFromParams;
    }

    // Method 3: Extract from hash or fragment
    const hashMatch = window.location.hash.match(/#?(\d{4,})/);
    if (hashMatch) {
      return hashMatch[1];
    }

    // Method 4: Look for work item in page title
    const titleMatch = document.title.match(/#?(\d{4,})/);
    if (titleMatch) {
      return titleMatch[1];
    }

    // Method 5: Look for work item number in page content
    const workItemHeaders = document.querySelectorAll('h1, h2, .work-item-title, [class*="work-item"], [class*="workitem"]');
    for (const header of workItemHeaders) {
      if (header.textContent) {
        const headerMatch = header.textContent.match(/#?(\d{4,})/);
        if (headerMatch) {
          return headerMatch[1];
        }
      }
    }

    return null;
  }

  getWorkItemTitle() {
    // Look for work item title in various places
    const titleSelectors = [
      '.work-item-title input',
      '.work-item-title textarea',
      '[aria-label*="Title"]',
      '[data-automation-key*="title"]',
      'input[placeholder*="Title"]',
      'h1', 'h2'
    ];

    for (const selector of titleSelectors) {
      const element = document.querySelector(selector);
      if (element) {
        const title = element.value || element.textContent || element.innerText;
        if (title && title.trim() && !title.includes('#')) {
          return title.trim();
        }
      }
    }

    return document.title || 'Work Item';
  }

  getWorkItemState() {
    // Look for state field in the form
    const stateSelectors = [
      '[aria-label*="State"] input',
      '[aria-label*="State"] [role="combobox"]',
      '[data-automation-key*="state"]',
      '.work-item-field input[aria-label*="State"]',
      '.work-item-field select[aria-label*="State"]'
    ];

    for (const selector of stateSelectors) {
      const element = document.querySelector(selector);
      if (element) {
        const stateValue = element.value || element.textContent || element.innerText;
        if (stateValue && stateValue.trim()) {
          return stateValue.trim();
        }
      }
    }

    // Alternative approach - look in work item fields
    const stateElements = document.querySelectorAll('.work-item-field');
    for (const element of stateElements) {
      const label = element.querySelector('label, .work-item-field-label');
      if (label && label.textContent.toLowerCase().includes('state')) {
        const value = element.querySelector('input, select, .combo-input, [role="combobox"]');
        if (value) {
          const stateText = value.textContent || value.value || value.innerText;
          if (stateText && stateText.trim()) {
            return stateText.trim();
          }
        }
      }
    }

    return 'Active'; // Default fallback state
  }

  getWorkItemType() {
    // Look for work item type field in the form
    const typeSelectors = [
      '[aria-label*="Work Item Type"] input',
      '[aria-label*="Work Item Type"] [role="combobox"]',
      '[data-automation-key*="workitemtype"]',
      '.work-item-field input[aria-label*="Type"]',
      '.work-item-field select[aria-label*="Type"]'
    ];

    for (const selector of typeSelectors) {
      const element = document.querySelector(selector);
      if (element) {
        const typeValue = element.value || element.textContent || element.innerText;
        if (typeValue && typeValue.trim()) {
          return typeValue.trim();
        }
      }
    }

    // Alternative approach - look in work item fields
    const typeElements = document.querySelectorAll('.work-item-field');
    for (const element of typeElements) {
      const label = element.querySelector('label, .work-item-field-label');
      if (label && label.textContent.toLowerCase().includes('type')) {
        const value = element.querySelector('input, select, .combo-input, [role="combobox"]');
        if (value) {
          const typeText = value.textContent || value.value || value.innerText;
          if (typeText && typeText.trim()) {
            return typeText.trim();
          }
        }
      }
    }

    // Try to extract from URL patterns or page context
    const url = window.location.href.toLowerCase();
    if (url.includes('bug')) return 'Bug';
    if (url.includes('task')) return 'Task';
    if (url.includes('story')) return 'User Story';
    if (url.includes('epic')) return 'Epic';

    return 'Feature'; // Default fallback type
  }

  createCategoryDropdown() {
    const categories = this.config.categories || ['Bugfix', 'Feature', 'Hotfix', 'Configuration'];
    const options = categories.map(category =>
      `<option value="${category}">${category}</option>`
    ).join('');

    return `
      <div id="category-dropdown" class="category-dropdown" style="
        display: none !important;
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        background: #ffffff !important;
        border: 1px solid #d2d0ce !important;
        border-radius: 2px !important;
        box-shadow: 0 6.4px 14.4px 0 rgba(0, 0, 0, 0.132), 0 1.2px 3.6px 0 rgba(0, 0, 0, 0.108) !important;
        padding: 12px !important;
        z-index: 2147483647 !important;
        min-width: 250px !important;
        max-width: 300px !important;
        font-family: 'Segoe UI', system-ui, sans-serif !important;
      ">
        <div style="margin-bottom: 12px;">
          <label style="font-weight: 600; font-size: 14px; color: #323130; margin-bottom: 6px; display: block;">Category:</label>
          <select id="category-select" style="
            width: 100%;
            padding: 8px 12px;
            border: 1px solid #d2d0ce;
            border-radius: 2px;
            font-size: 14px;
            font-family: 'Segoe UI', system-ui, sans-serif;
            line-height: 1.428571429;
            background: #ffffff;
            color: #323130;
            transition: border-color 0.1s ease-out, box-shadow 0.1s ease-out;
            min-height: 32px;
          ">
            <option value="">Select Category</option>
            ${options}
          </select>
        </div>
        <div style="display: flex; gap: 12px;">
          <button id="add-to-deployment" style="
            flex: 1;
            padding: 6px 16px;
            background: #0078d4;
            color: #ffffff;
            border: 1px solid #0078d4;
            border-radius: 2px;
            font-size: 14px;
            font-weight: 400;
            font-family: 'Segoe UI', system-ui, sans-serif;
            cursor: pointer;
            transition: all 0.1s ease-out;
            min-height: 32px;
            text-align: center;
            outline: none;
          ">Add</button>
          <button id="cancel-deployment" style="
            flex: 1;
            padding: 6px 16px;
            background: #ffffff;
            color: #323130;
            border: 1px solid #d2d0ce;
            border-radius: 2px;
            font-size: 14px;
            font-weight: 400;
            font-family: 'Segoe UI', system-ui, sans-serif;
            cursor: pointer;
            transition: all 0.1s ease-out;
            min-height: 32px;
            text-align: center;
            outline: none;
          ">Cancel</button>
        </div>
      </div>
    `;
  }

  setupDeploymentTicketEvents() {
    const button = document.getElementById('deployment-ticket-btn');
    const dropdown = document.getElementById('category-dropdown');
    const addButton = document.getElementById('add-to-deployment');
    const cancelButton = document.getElementById('cancel-deployment');
    const select = document.getElementById('category-select');

    if (!button || !dropdown) return;

    // Make the button container relative for dropdown positioning with high priority
    button.parentElement.style.setProperty('position', 'relative', 'important');
    button.parentElement.style.setProperty('z-index', '999998', 'important');

    button.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = dropdown.style.display === 'block';

      if (isVisible) {
        dropdown.style.setProperty('display', 'none', 'important');
      } else {
        // Calculate position dynamically
        const rect = button.getBoundingClientRect();
        const dropdownWidth = 250;

        // Position below and to the right of the button
        dropdown.style.setProperty('top', (rect.bottom + 5) + 'px', 'important');
        dropdown.style.setProperty('left', (rect.right - dropdownWidth) + 'px', 'important');
        dropdown.style.setProperty('display', 'block', 'important');
      }
    });

    if (addButton) {
      addButton.addEventListener('click', async () => {
        const category = select.value;
        if (!category) {
          alert('Please select a category.');
          return;
        }

        try {
          await this.addToDeploymentTicket(category);
          dropdown.style.display = 'none';
        } catch (error) {
          console.error('Error adding to deployment ticket:', error);
          // Show manual fallback
          this.showManualInstructions(this.getWorkItemId(), this.getWorkItemTitle(), category);
          dropdown.style.display = 'none';
        }
      });
    }

    if (cancelButton) {
      cancelButton.addEventListener('click', () => {
        dropdown.style.display = 'none';
      });
    }

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
      if (!button.contains(e.target) && !dropdown.contains(e.target)) {
        dropdown.style.display = 'none';
      }
    });
  }

  async isWorkItemAlreadyInDeployment() {
    try {
      const workItemId = this.getWorkItemId();

      if (!workItemId) {
        return false;
      }

      if (!this.contextValid) {
        return false;
      }

      const result = await this.safeRuntimeSendMessage({
        action: 'checkDeploymentTicket',
        workItemId: workItemId
      });

      return result.exists || false;
    } catch (error) {
      console.error('Error checking deployment ticket:', error);
      return false;
    }
  }

  async addToDeploymentTicket(category) {
    try {
      const workItemId = this.getWorkItemId();

      if (!workItemId) {
        console.error('Could not get work item ID');
        alert('Could not determine work item ID from page');
        return;
      }

      // Re-test extension context before critical operation
      await this.testExtensionContext();
      
      if (!this.contextValid) {
        console.error('Extension context invalid');
        alert('Extension context is invalid.\n\nThis usually happens when the extension is updated or reloaded.\nPlease refresh the page and try again.');
        return;
      }

      // Check for duplicates first
      const alreadyExists = await this.isWorkItemAlreadyInDeployment();

      if (alreadyExists) {
        alert(`Work item #${workItemId} is already in the deployment ticket.`);
        return;
      }

      const workItemInfo = this.getWorkItemInfo();

      const request = {
        action: 'addToDeploymentTicket',
        workItemId: workItemId,
        title: workItemInfo.title,
        category: category,
        url: window.location.href,
        simpleFormat: true // Use simple #{number} format
      };


      const result = await this.safeRuntimeSendMessage(request);

      if (result && result.success) {
        alert(`Work item #${workItemId} successfully added to deployment ticket!`);

        // Show success feedback
        const button = document.getElementById('deployment-ticket-btn');
        if (button) {
          const buttonText = button.querySelector('.bolt-button-text');
          const originalText = buttonText.textContent;
          buttonText.textContent = '✓ Added';
          button.disabled = true;
          setTimeout(() => {
            buttonText.textContent = originalText;
            button.disabled = false;
          }, 2000);
        }
      } else {
        console.error('Failed to add to deployment ticket:', result);
        alert('Failed to add to deployment ticket: ' + (result?.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error adding to deployment ticket:', error);
      
      if (error.message && error.message.includes('Extension context invalidated')) {
        alert('Extension context invalidated.\n\nThis happens when the extension is updated or reloaded.\nPlease refresh the page and try again.');
      } else if (chrome.runtime.lastError) {
        alert('Extension communication error: ' + chrome.runtime.lastError.message + '\n\nPlease refresh the page and try again.');
      } else {
        alert('Error adding to deployment ticket: ' + error.message + '\n\nIf the problem persists, please refresh the page.');
      }
    }
  }

  getWorkItemInfo() {
    return {
      title: this.getWorkItemTitle(),
      id: this.getWorkItemId(),
      state: this.getWorkItemState()
    };
  }

  showSuccessState(button, dropdown) {
    alert('Work item added to deployment ticket successfully!');
    dropdown.style.display = 'none';
    button.disabled = true;
    button.classList.add('disabled');
    button.classList.remove('enabled');
    button.querySelector('.bolt-button-text').textContent = '✓ Added to Deployment';
  }

  showManualInstructions(workItemId, title, category) {
    const message = `Manual Deployment Addition:\n\n` +
      `Work Item: #${workItemId}\n` +
      `Title: ${title}\n` +
      `Category: ${category}\n\n` +
      `Please add this work item to your deployment ticket manually.`;

    // Copy to clipboard if possible
    if (navigator.clipboard) {
      navigator.clipboard.writeText(`#${workItemId} - ${title} (${category})`);
      alert(message + '\n\nWork item details copied to clipboard!');
    } else {
      alert(message);
    }
  }

  getDisabledReason(state) {
    if (!this.config.categories || this.config.categories.length === 0) {
      return 'No deployment categories configured';
    }
    if (!this.getWorkItemId()) {
      return 'Could not determine work item ID';
    }
    return `Work item status: ${state}`;
  }

  enhanceBranchCreation() {
    // Watch for branch creation modal
    this.setupBranchModalObserver();
  }

  setupBranchModalObserver() {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Check for branch creation modals
            const modalSelectors = [
              '[aria-label*="Create a GitHub Branch"]',
              '[aria-label*="Create a branch"]',
              '.branch-name-form-item',
              '.item-name-input',
              '[class*="branch-create"]',
              '[class*="create-branch"]'
            ];

            let foundModal = false;
            for (const selector of modalSelectors) {
              if (node.querySelector && (node.querySelector(selector) || node.matches && node.matches(selector))) {
                foundModal = true;
                break;
              }
            }

            // Also check text content
            if (!foundModal && node.textContent) {
              const text = node.textContent.toLowerCase();
              if (text.includes('create a branch') || text.includes('create a github branch')) {
                foundModal = true;
              }
            }

            if (foundModal) {
              setTimeout(() => this.addSlugGeneratorToBranchModal(node), 200);
            }
          }
        });
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  addSlugGeneratorToBranchModal(modal) {
    if (modal.querySelector('.slug-generator')) {
      return; // Already added
    }


    // Find branch name input with multiple strategies
    let branchNameInput = null;
    const inputSelectors = [
      'input[aria-label="Branch Name"]',
      'input[placeholder="Branch Name"]',
      'input[placeholder*="branch"]',
      'input[placeholder*="name"]',
      '.item-name-input',
      'input[aria-labelledby*="label"]',
      'input[type="text"]'
    ];

    for (const selector of inputSelectors) {
      const inputs = modal.querySelectorAll(selector);
      for (const input of inputs) {
        const label = input.getAttribute('aria-label') || input.placeholder || '';
        if (label.toLowerCase().includes('name') || label.toLowerCase().includes('branch') || inputs.length === 1) {
          branchNameInput = input;
          break;
        }
      }
      if (branchNameInput) break;
    }

    if (!branchNameInput) {
      console.warn(' Branch name input not found in modal');
      return;
    }


    // Create slug generator button
    const slugButton = document.createElement('button');
    slugButton.type = 'button';
    slugButton.className = 'slug-generator bolt-button bolt-button-primary';
    slugButton.textContent = 'Auto-fill';
    slugButton.title = 'Auto-fill branch name from work item title';

    // Style the button to match Azure DevOps dialog buttons
    slugButton.style.cssText = `
      background-color: #0078d4;
      color: #ffffff;
      border: 1px solid #0078d4;
      border-radius: 2px;
      padding: 6px 16px;
      margin-left: 8px;
      cursor: pointer;
      font-size: 14px;
      font-weight: 400;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Oxygen", "Ubuntu", "Cantarell", "Fira Sans", "Droid Sans", "Helvetica Neue", sans-serif;
      line-height: 20px;
      min-height: 32px;
      min-width: 75px;
      text-align: center;
      vertical-align: middle;
      transition: all 80ms linear;
      outline: transparent;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    `;

    // Add hover and active effects matching Azure DevOps
    slugButton.addEventListener('mouseenter', () => {
      slugButton.style.backgroundColor = '#106ebe';
      slugButton.style.borderColor = '#106ebe';
    });

    slugButton.addEventListener('mouseleave', () => {
      slugButton.style.backgroundColor = '#0078d4';
      slugButton.style.borderColor = '#0078d4';
    });

    slugButton.addEventListener('mousedown', () => {
      slugButton.style.backgroundColor = '#004578';
      slugButton.style.borderColor = '#004578';
    });

    slugButton.addEventListener('mouseup', () => {
      slugButton.style.backgroundColor = '#106ebe';
      slugButton.style.borderColor = '#106ebe';
    });

    // Find the best place to insert the button
    const inputContainer = branchNameInput.closest('.flex-row, .branch-name-form-item, .flex-column, .form-group') ||
      branchNameInput.parentElement;

    if (inputContainer) {
      // Try to add next to input or after input container
      const flexRow = inputContainer.querySelector('.flex-row') || inputContainer;
      if (flexRow.style.display === 'flex' || flexRow.classList.contains('flex-row')) {
        flexRow.appendChild(slugButton);
      } else {
        // Create a wrapper
        const wrapper = document.createElement('div');
        wrapper.style.display = 'flex';
        wrapper.style.alignItems = 'center';
        wrapper.style.gap = '8px';
        wrapper.style.marginTop = '8px';
        wrapper.appendChild(slugButton);
        inputContainer.appendChild(wrapper);
      }

      slugButton.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await this.generateBranchSlug(branchNameInput, slugButton);
      });

    }
  }

  async generateBranchSlug(input, button) {
    const originalText = button.textContent;
    button.textContent = 'Generating...';
    button.disabled = true;
    button.style.opacity = '0.6';
    button.style.cursor = 'not-allowed';

    try {
      const workItemId = this.getWorkItemId();
      const workItemTitle = this.getWorkItemTitle();

      if (!workItemId || !workItemTitle) {
        throw new Error('Could not determine work item ID or title from page');
      }

      let slug = '';

      if (this.contextValid) {
        // Try to use extension background script for advanced slug generation
        try {
          const response = await chrome.runtime.sendMessage({
            action: 'generateSlug',
            workItemId: workItemId,
            title: workItemTitle
          });

          if (response && response.success) {
            slug = response.data;
          }
        } catch (error) {
          console.warn(' Extension context failed, using fallback slug generation');
          this.contextValid = false;
        }
      }

      if (!slug) {
        // Fallback: Generate slug locally using config
        slug = this.generateSlugLocally(workItemId, workItemTitle, this.config);
      }

      input.value = slug;

      // Trigger various events to ensure the UI updates properly
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new Event('blur', { bubbles: true }));
      input.focus();

      // Show success feedback
      button.textContent = 'Generated!';
      button.style.backgroundColor = '#107c10';
      button.style.borderColor = '#107c10';

      setTimeout(() => {
        button.textContent = originalText;
        button.disabled = false;
        button.style.opacity = '1';
        button.style.cursor = 'pointer';
        button.style.backgroundColor = '#0078d4';
        button.style.borderColor = '#0078d4';
      }, 2000);

    } catch (error) {
      console.error('Error generating slug:', error);

      // Show error feedback
      button.textContent = 'Error';
      button.style.backgroundColor = '#d13438';
      button.style.borderColor = '#d13438';
      button.style.opacity = '1';
      button.style.cursor = 'pointer';
      button.title = `Error: ${error.message}`;

      setTimeout(() => {
        button.textContent = originalText;
        button.disabled = false;
        button.style.opacity = '1';
        button.style.cursor = 'pointer';
        button.style.backgroundColor = '#0078d4';
        button.style.borderColor = '#0078d4';
        button.title = 'Auto-fill branch name from work item title';
      }, 3000);
    }
  }

  generateSlugLocally(workItemId, title, config = {}) {
    // Use the same logic as service worker with config parameters
    let format = config.branchNamingFormat || '{id}-{title}';
    if (format === 'custom') {
      format = config.customBranchFormat || '{id}-{title}';
    }

    const prefix = config.branchPrefix || '';
    const caseFormat = config.branchCaseFormat || 'kebab';
    const removeSpecial = config.removeSpecialChars !== false;
    const maxLength = config.maxBranchLength || 50;

    // Create slug from title
    let titleSlug = title.toLowerCase();

    if (removeSpecial) {
      titleSlug = titleSlug
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Remove accents
        .replace(/[^a-z0-9\s-]/g, '') // Remove special chars
        .replace(/\s+/g, '-') // Replace spaces with hyphens
        .replace(/-+/g, '-') // Remove multiple hyphens
        .replace(/^-|-$/g, ''); // Remove leading/trailing hyphens
    } else {
      titleSlug = titleSlug.replace(/\s+/g, '-');
    }

    // Apply case format
    switch (caseFormat) {
      case 'snake':
        titleSlug = titleSlug.replace(/-/g, '_');
        break;
      case 'camel':
        titleSlug = titleSlug.replace(/-([a-z])/g, (match, letter) => letter.toUpperCase());
        break;
      case 'lower':
        titleSlug = titleSlug.replace(/-/g, '');
        break;
      // 'kebab' is default, no change needed
    }

    // Try to get work item type from page, fallback to 'feature'
    const workItemType = this.getWorkItemType() || 'feature';

    // Replace format variables (including legacy {slug} for compatibility)
    let branchName = format
      .replace(/{id}/g, workItemId)
      .replace(/{title}/g, titleSlug)
      .replace(/{slug}/g, titleSlug)
      .replace(/{type}/g, workItemType.toLowerCase());

    // Add prefix
    branchName = prefix + branchName;

    // Truncate if too long
    if (branchName.length > maxLength) {
      branchName = branchName.substring(0, maxLength).replace(/-+$/, '');
    }

    return branchName;
  }

  setupMutationObserver() {
    this.observer = new MutationObserver((mutations) => {
      let shouldRefresh = false;

      mutations.forEach((mutation) => {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              // Check for work item form changes
              if (node.matches && (
                node.matches('.work-item-form, .work-item-header, .work-item-header-command-bar') ||
                node.querySelector('.work-item-form, .work-item-header, .work-item-header-command-bar')
              )) {
                shouldRefresh = true;
              }
            }
          });
        }
      });

      if (shouldRefresh) {
        // Debounce refresh
        clearTimeout(this.refreshTimeout);
        this.refreshTimeout = setTimeout(() => {
          this.refreshEnhancements();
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
    const existingButton = document.getElementById('deployment-ticket-btn');
    if (existingButton && existingButton.parentElement) {
      existingButton.parentElement.remove();
    }

    // Re-setup enhancements
    setTimeout(() => {
      this.setupWorkItemEnhancements();
    }, 100);
  }

  destroy() {
    
    // Disconnect mutation observer
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    
    // Remove deployment button if it exists
    const deploymentButton = document.getElementById('deployment-ticket-btn');
    if (deploymentButton && deploymentButton.parentElement) {
      deploymentButton.parentElement.remove();
    }
    
    // Remove dropdown if it exists
    const dropdown = document.getElementById('category-dropdown');
    if (dropdown) {
      dropdown.remove();
    }
    
    // Remove any slug generator buttons
    const slugButtons = document.querySelectorAll('.slug-generator');
    slugButtons.forEach(button => {
      button.remove();
    });
    
  }
}

// Initialize work item enhancer
const workItemEnhancer = new WorkItemEnhancer();

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  workItemEnhancer.destroy();
});

// Additional initialization for SPA navigation
let lastUrl = location.href;
let currentEnhancer = workItemEnhancer; // Reference to the current enhancer instance

new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    
    setTimeout(() => {
      // Create a temporary instance to check URL validity
      const tempChecker = new (class {
        isWorkItemPage() {
          const currentUrl = window.location.href;
          const urlParams = new URLSearchParams(window.location.search);
          
          const isDirectWorkItemPage = currentUrl.includes('/_workitems/edit/') || currentUrl.includes('/workitems/');
          const hasWorkItemParam = urlParams.has('workitem');
          const isWorkItemModal = currentUrl.includes('_boards/') && hasWorkItemParam;
          
          return isDirectWorkItemPage || isWorkItemModal;
        }
      });
      
      if (tempChecker.isWorkItemPage()) {
        // Destroy previous instance if it exists
        if (currentEnhancer) {
          currentEnhancer.destroy();
        }
        // Create new instance
        currentEnhancer = new WorkItemEnhancer();
      } else {
        // Destroy enhancer if we navigated away from work item page
        if (currentEnhancer) {
          currentEnhancer.destroy();
          currentEnhancer = null;
        }
      }
    }, 500);
  }
}).observe(document, { subtree: true, childList: true });
