// Azure DevOps Enhanced - Branch Creation Enhancer
class BranchEnhancer {
  constructor() {
    this.config = {};
    this.init();
  }

  async init() {
    await this.loadConfiguration();
    this.detectAndEnhance();

    // Watch for dynamic content changes
    this.observePageChanges();
  }

  async loadConfiguration() {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'getConfig' });
      if (response.success) {
        this.config = response.data;
      }
    } catch (error) {
      console.error('Error loading configuration:', error);
    }
  }

  observePageChanges() {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.addedNodes.length > 0) {
          // Check if branch creation forms were added
          setTimeout(() => this.detectAndEnhance(), 100);
        }
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  detectAndEnhance() {
    // Azure DevOps branch creation
    this.enhanceAzureDevOpsBranch();

    // GitHub branch creation
    this.enhanceGitHubBranch();
  }

  enhanceAzureDevOpsBranch() {
    // Look for Azure DevOps branch creation modal/form
    const selectors = [
      'input[aria-label*="branch name"]',
      'input[placeholder*="branch name"]',
      'input[name*="branchName"]',
      '.ms-TextField-field[aria-label*="Name"]',
      '.ms-TextField-field[placeholder*="Enter branch name"]',
      'input[data-automation-id="branch-name-input"]'
    ];

    for (const selector of selectors) {
      const branchInput = document.querySelector(selector);
      if (branchInput && !branchInput.dataset.enhanced) {
        this.addBranchButton(branchInput, 'azure');
        branchInput.dataset.enhanced = 'true';
      }
    }

    // Also check for modal dialogs
    const modals = document.querySelectorAll('.ms-Modal, .ms-Dialog, .bolt-modal');
    modals.forEach(modal => {
      if (modal.textContent.toLowerCase().includes('branch') ||
        modal.textContent.toLowerCase().includes('create')) {
        const inputs = modal.querySelectorAll('input[type="text"]');
        inputs.forEach(input => {
          if (!input.dataset.enhanced &&
            (input.placeholder?.toLowerCase().includes('branch') ||
              input.getAttribute('aria-label')?.toLowerCase().includes('branch') ||
              input.getAttribute('aria-label')?.toLowerCase().includes('name'))) {
            this.addBranchButton(input, 'azure');
            input.dataset.enhanced = 'true';
          }
        });
      }
    });
  }

  enhanceGitHubBranch() {
    // Look for GitHub branch creation elements
    const selectors = [
      'input[name="new_branch_name"]',
      'input[placeholder*="Branch name"]',
      'input[aria-label*="Branch name"]',
      '.js-new-branch-name',
      'input[data-testid="branch-name-input"]'
    ];

    for (const selector of selectors) {
      const branchInput = document.querySelector(selector);
      if (branchInput && !branchInput.dataset.enhanced) {
        this.addBranchButton(branchInput, 'github');
        branchInput.dataset.enhanced = 'true';
      }
    }

    // Check for GitHub modals and dropdowns
    const containers = document.querySelectorAll('.dropdown-menu, .SelectMenu, .overlay');
    containers.forEach(container => {
      const inputs = container.querySelectorAll('input[type="text"]');
      inputs.forEach(input => {
        if (!input.dataset.enhanced &&
          (input.placeholder?.toLowerCase().includes('branch') ||
            input.getAttribute('aria-label')?.toLowerCase().includes('branch'))) {
          this.addBranchButton(input, 'github');
          input.dataset.enhanced = 'true';
        }
      });
    });
  }

  addBranchButton(branchInput, platform) {
    // Skip if button already exists
    if (branchInput.parentElement.querySelector('.auto-branch-btn')) {
      return;
    }

    const button = document.createElement('button');
    button.className = 'auto-branch-btn';
    button.type = 'button';
    button.innerHTML = '🔧 Generate Slug';
    button.title = 'Auto-generate branch name from work item';

    // Style the button based on platform
    if (platform === 'azure') {
      button.style.cssText = `
        margin-left: 8px;
        padding: 6px 12px;
        background: #0078d4;
        color: white;
        border: 1px solid #106ebe;
        border-radius: 2px;
        cursor: pointer;
        font-size: 12px;
        vertical-align: middle;
      `;
    } else if (platform === 'github') {
      button.style.cssText = `
        margin-left: 8px;
        padding: 6px 12px;
        background: #2ea043;
        color: white;
        border: 1px solid #2ea043;
        border-radius: 6px;
        cursor: pointer;
        font-size: 12px;
        vertical-align: middle;
      `;
    }

    // Add hover effects
    button.addEventListener('mouseenter', () => {
      button.style.opacity = '0.9';
    });

    button.addEventListener('mouseleave', () => {
      button.style.opacity = '1';
    });

    // Add click handler
    button.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await this.generateBranchSlug(branchInput, button);
    });

    // Insert button next to input
    const container = branchInput.parentElement;

    // Try to find a good position for the button
    if (container.style.display === 'flex' || container.classList.contains('flex')) {
      container.appendChild(button);
    } else {
      // Create a wrapper if needed
      const wrapper = document.createElement('div');
      wrapper.style.display = 'inline-flex';
      wrapper.style.alignItems = 'center';
      wrapper.style.gap = '8px';

      container.insertBefore(wrapper, branchInput.nextSibling);
      wrapper.appendChild(button);
    }
  }

  async generateBranchSlug(branchInput, button) {
    const originalText = button.textContent;
    button.textContent = '⏳ Generating...';
    button.disabled = true;

    try {
      // Extract work item ID from current URL or page context
      const workItemId = this.extractWorkItemId();

      if (!workItemId) {
        throw new Error('No work item found. Please navigate from a work item page.');
      }

      // Generate slug via service worker
      const response = await chrome.runtime.sendMessage({
        action: 'generateSlug',
        workItemId: workItemId
      });

      if (response.success) {
        branchInput.value = response.data;

        // Trigger input events to ensure the UI updates
        branchInput.dispatchEvent(new Event('input', { bubbles: true }));
        branchInput.dispatchEvent(new Event('change', { bubbles: true }));

        // Show success feedback
        button.textContent = '✅ Generated!';
        setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 2000);
      } else {
        throw new Error(response.error || 'Failed to generate slug');
      }
    } catch (error) {
      console.error('Error generating branch slug:', error);

      // Show error feedback
      button.textContent = '❌ Error';
      button.title = error.message;

      setTimeout(() => {
        button.textContent = originalText;
        button.disabled = false;
        button.title = 'Auto-generate branch name from work item';
      }, 3000);
    }
  }

  extractWorkItemId() {
    // Try multiple methods to extract work item ID

    // Method 1: From URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    const workItemFromUrl = urlParams.get('workitem') || urlParams.get('wi');
    if (workItemFromUrl) {
      return workItemFromUrl;
    }

    // Method 2: From URL path (/_workitems/edit/12345)
    const pathMatch = window.location.pathname.match(/\/_workitems\/(?:edit\/)?(\d+)/);
    if (pathMatch) {
      return pathMatch[1];
    }

    // Method 3: From page context or data attributes
    const workItemElements = document.querySelectorAll('[data-work-item-id]');
    if (workItemElements.length > 0) {
      return workItemElements[0].dataset.workItemId;
    }

    // Method 4: From page title or headers containing work item numbers
    const titleMatch = document.title.match(/#?(\d{4,})/);
    if (titleMatch) {
      return titleMatch[1];
    }

    // Method 5: Look for work item references in page content
    const workItemLinks = document.querySelectorAll('a[href*="_workitems"]');
    for (const link of workItemLinks) {
      const linkMatch = link.href.match(/\/_workitems\/(?:edit\/)?(\d+)/);
      if (linkMatch) {
        return linkMatch[1];
      }
    }

    // Method 6: From localStorage or sessionStorage (if available)
    try {
      const storedWorkItem = localStorage.getItem('currentWorkItem') ||
        sessionStorage.getItem('currentWorkItem');
      if (storedWorkItem) {
        return storedWorkItem;
      }
    } catch (e) {
      // Ignore storage errors
    }

    return null;
  }
}

// Initialize when page is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new BranchEnhancer();
  });
} else {
  new BranchEnhancer();
}

// Also initialize on navigation changes (for SPAs)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    setTimeout(() => {
      new BranchEnhancer();
    }, 500);
  }
}).observe(document, { subtree: true, childList: true });
