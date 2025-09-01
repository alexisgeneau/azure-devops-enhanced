// Azure DevOps Enhanced - Popup Script
class PopupManager {
  constructor() {
    this.config = {};
    this.stats = { changelogsGenerated: 0, itemsDeployed: 0 };
    this.init();
  }

  async init() {
    await this.loadConfiguration();
    await this.loadStats();
    this.setupEventListeners();
    this.populateForm();
    this.updateStats();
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

  async loadStats() {
    try {
      const result = await chrome.storage.local.get(['extensionStats']);
      if (result.extensionStats) {
        this.stats = result.extensionStats;
      }
    } catch (error) {
      console.error('Error loading stats:', error);
    }
  }

  setupEventListeners() {
    // Tab switching
    document.querySelectorAll('.tab-button').forEach(button => {
      button.addEventListener('click', (e) => this.switchTab(e.target.dataset.tab));
    });

    // Branch format handling
    const branchNamingFormat = document.getElementById('branch-naming-format');
    const customFormatGroup = document.getElementById('custom-format-group');
    const customBranchFormat = document.getElementById('custom-branch-format');
    const branchPrefix = document.getElementById('branch-prefix');
    const branchCaseFormat = document.getElementById('branch-case-format');
    const removeSpecialChars = document.getElementById('remove-special-chars');
    const maxBranchLength = document.getElementById('max-branch-length');

    // Show/hide custom format input
    if (branchNamingFormat) {
      branchNamingFormat.addEventListener('change', () => {
        if (branchNamingFormat.value === 'custom') {
          customFormatGroup.style.display = 'block';
        } else {
          customFormatGroup.style.display = 'none';
        }
        this.updateBranchPreview();
      });

      // Update preview when any field changes
      [branchNamingFormat, customBranchFormat, branchPrefix, branchCaseFormat, removeSpecialChars, maxBranchLength].forEach(element => {
        if (element) {
          element.addEventListener('change', () => this.updateBranchPreview());
          element.addEventListener('input', () => this.updateBranchPreview());
        }
      });
    }

    // General tab events
    document.getElementById('test-connection').addEventListener('click', () => this.testConnection());
    document.getElementById('token-help').addEventListener('click', (e) => {
      e.preventDefault();
      this.showTokenHelp();
    });

    // Deployment tab events
    document.getElementById('add-category-btn').addEventListener('click', () => this.addCategory());
    document.getElementById('new-category').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.addCategory();
    });
    document.getElementById('auto-detect-categories').addEventListener('click', () => this.autoDetectCategories());

    // Real-time URL validation
    document.getElementById('deployment-url').addEventListener('input', (e) => {
      this.validateDeploymentUrl(e.target.value);
    });

    // Changelog tab events
    document.getElementById('changelog-template').addEventListener('input', () => this.updateChangelogPreview());

    // Footer events
    document.getElementById('save-settings').addEventListener('click', () => this.saveConfiguration());
    document.getElementById('reset-settings').addEventListener('click', () => this.resetSettings());

    // Form change events
    document.querySelectorAll('input, textarea, select').forEach(element => {
      element.addEventListener('change', () => this.markAsChanged());
    });
  }

  switchTab(tabName) {
    // Update tab buttons
    document.querySelectorAll('.tab-button').forEach(button => {
      button.classList.remove('active');
    });
    document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.remove('active');
    });
    document.getElementById(`${tabName}-tab`).classList.add('active');
  }

  populateForm() {
    // General tab
    document.getElementById('azure-url').value = this.config.organizationUrl || '';
    document.getElementById('project-name').value = this.config.projectName || '';
    document.getElementById('personal-token').value = this.config.personalAccessToken || '';
    document.getElementById('auto-save-changelog').checked = this.config.autoSaveChangelog !== false;

    // Deployment tab
    document.getElementById('deployment-url').value = this.config.deploymentTicketUrl || '';
    this.populateCategories();

    // Branch format tab
    if (document.getElementById('branch-naming-format')) {
      document.getElementById('branch-naming-format').value = this.config.branchNamingFormat || '{id}-{title}';
      document.getElementById('custom-branch-format').value = this.config.customBranchFormat || '{id}-{title}';
      document.getElementById('branch-prefix').value = this.config.branchPrefix || '';
      document.getElementById('branch-case-format').value = this.config.branchCaseFormat || 'kebab';
      document.getElementById('remove-special-chars').checked = this.config.removeSpecialChars !== false;
      document.getElementById('max-branch-length').value = this.config.maxBranchLength || 50;

      // Show custom format if selected
      if (this.config.branchNamingFormat === 'custom') {
        document.getElementById('custom-format-group').style.display = 'block';
      }

      this.updateBranchPreview();
    }

    // Changelog tab
    document.getElementById('changelog-template').value = this.config.changelogTemplate || '• [{id}]({url}) | [{type}] {title}';
    document.getElementById('include-tasks').checked = this.config.includeTasks !== false;
    document.getElementById('group-by-type').checked = this.config.groupByType === true;
    this.updateChangelogPreview();
  }

  populateCategories() {
    const categoriesList = document.getElementById('categories-list');
    categoriesList.innerHTML = '';

    const categories = this.config.categories || [];
    categories.forEach((category, index) => {
      const categoryItem = document.createElement('div');
      categoryItem.className = 'category-item';
      categoryItem.innerHTML = `
        <span class="category-name">${category}</span>
        <button class="remove-category" data-index="${index}">×</button>
      `;

      categoryItem.querySelector('.remove-category').addEventListener('click', (e) => {
        this.removeCategory(parseInt(e.target.dataset.index));
      });

      categoriesList.appendChild(categoryItem);
    });
  }

  addCategory() {
    const input = document.getElementById('new-category');
    const category = input.value.trim();

    if (!category) {
      this.showMessage('Please enter a category name', 'error');
      return;
    }

    if (!this.config.categories) {
      this.config.categories = [];
    }

    if (this.config.categories.includes(category)) {
      this.showMessage('Category already exists', 'error');
      return;
    }

    this.config.categories.push(category);
    input.value = '';
    this.populateCategories();
    this.markAsChanged();
  }

  removeCategory(index) {
    if (this.config.categories && this.config.categories.length > index) {
      this.config.categories.splice(index, 1);
      this.populateCategories();
      this.markAsChanged();
    }
  }

  async testConnection() {
    const button = document.getElementById('test-connection');
    const token = document.getElementById('personal-token').value.trim();

    if (!token) {
      this.showMessage('Please enter a Personal Access Token', 'error');
      return;
    }

    button.classList.add('loading');
    button.disabled = true;

    try {
      const response = await chrome.runtime.sendMessage({
        action: 'validateToken',
        token: token
      });

      if (response.success && response.data) {
        this.showMessage('Connection successful!', 'success');
      } else {
        this.showMessage('Connection failed. Please check your token.', 'error');
      }
    } catch (error) {
      this.showMessage('Error testing connection: ' + error.message, 'error');
    } finally {
      button.classList.remove('loading');
      button.disabled = false;
    }
  }

  async autoDetectCategories() {
    const button = document.getElementById('auto-detect-categories');
    const deploymentUrl = document.getElementById('deployment-url').value.trim();

    if (!deploymentUrl) {
      this.showMessage('Please enter a deployment ticket URL first', 'error');
      return;
    }

    button.classList.add('loading');
    button.disabled = true;

    try {
      // Extract ticket ID from URL - support multiple URL formats
      let ticketId = null;

      // Try different patterns for Azure DevOps URLs
      const patterns = [
        /edit\/(\d+)/, // Standard edit URL: /_workitems/edit/12345
        /workitem=(\d+)/, // Query parameter: ?workitem=12345
        /_workitems\/(\d+)/, // Alternative format: /_workitems/12345
        /workItems\/(\d+)/ // Another format: /workItems/12345
      ];

      for (const pattern of patterns) {
        const match = deploymentUrl.match(pattern);
        if (match) {
          ticketId = match[1];
          break;
        }
      }

      if (!ticketId) {
        this.showMessage('Could not extract ticket ID from URL. Please use a direct work item URL.', 'error');
        return;
      }

      const response = await chrome.runtime.sendMessage({
        action: 'autoDetectCategories',
        deploymentTicketId: ticketId
      });

      if (response.success && response.data.length > 0) {
        this.config.categories = response.data;
        this.populateCategories();
        this.markAsChanged();
        this.showMessage(`Found ${response.data.length} categories`, 'success');
      } else {
        this.showMessage('No categories found in deployment ticket', 'warning');
      }
    } catch (error) {
      this.showMessage('Error detecting categories: ' + error.message, 'error');
    } finally {
      button.classList.remove('loading');
      button.disabled = false;
    }
  }

  updateChangelogPreview() {
    const template = document.getElementById('changelog-template').value;
    const includesTasks = document.getElementById('include-tasks').checked;
    const groupByType = document.getElementById('group-by-type').checked;

    // Sample data for preview
    const sampleItems = [
      { id: '29997', type: 'User Story', title: 'Configure tous les liens production SiPLEC sur toutes les APP et WEB' },
      { id: '29751', type: 'Task', title: 'Gestion des tarifs préférentiel Charge E.Lec par agreements' },
      { id: '28819', type: 'Bug', title: 'Refonte de la Resource User' }
    ];

    let preview = '';
    const baseUrl = this.config.organizationUrl || 'https://rexelfrance.visualstudio.com';
    const project = this.config.projectName || 'Freshmile';

    if (groupByType) {
      const grouped = {};
      sampleItems.forEach(item => {
        if (!grouped[item.type]) grouped[item.type] = [];
        grouped[item.type].push(item);
      });

      Object.keys(grouped).forEach(type => {
        preview += `<strong>${type}s:</strong><br>`;
        grouped[type].forEach(item => {
          const url = `${baseUrl}/${project}/_workitems/edit/${item.id}`;
          const line = template
            .replace('{id}', item.id)
            .replace('{url}', url)
            .replace('{type}', item.type)
            .replace('{title}', item.title);
          preview += line.replace(/\[(.*?)\]\((.*?)\)/, '<a href="$2">$1</a>') + '<br>';
        });
        preview += '<br>';
      });
    } else {
      sampleItems.forEach(item => {
        if (!includesTasks && item.type === 'Task') return;

        const url = `${baseUrl}/${project}/_workitems/edit/${item.id}`;
        const line = template
          .replace('{id}', item.id)
          .replace('{url}', url)
          .replace('{type}', item.type)
          .replace('{title}', item.title);
        preview += line.replace(/\[(.*?)\]\((.*?)\)/, '<a href="$2">$1</a>') + '<br>';
      });
    }

    document.getElementById('changelog-preview').innerHTML = preview;
  }

  updateBranchPreview() {
    const branchNamingFormat = document.getElementById('branch-naming-format');
    const customBranchFormat = document.getElementById('custom-branch-format');
    const branchPrefix = document.getElementById('branch-prefix');
    const branchCaseFormat = document.getElementById('branch-case-format');
    const removeSpecialChars = document.getElementById('remove-special-chars');
    const maxBranchLength = document.getElementById('max-branch-length');
    const branchPreview = document.getElementById('branch-preview');

    if (!branchNamingFormat || !branchPreview) return;

    const format = branchNamingFormat.value === 'custom' ? customBranchFormat.value : branchNamingFormat.value;
    const prefix = branchPrefix.value || '';
    const caseFormat = branchCaseFormat.value;
    const maxLength = parseInt(maxBranchLength.value) || 50;

    // Sample data
    const sampleId = '30021';
    const sampleTitle = 'Fix login bug with special characters';

    let branchName = this.generateBranchPreview(format, sampleId, sampleTitle, prefix, caseFormat, removeSpecialChars.checked, maxLength);
    branchPreview.textContent = branchName;
  }

  generateBranchPreview(format, id, title, prefix, caseFormat, removeSpecial, maxLength) {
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

    // Replace format variables
    let branchName = format
      .replace(/{id}/g, id)
      .replace(/{title}/g, titleSlug);

    // Add prefix
    branchName = prefix + branchName;

    // Truncate if too long
    if (branchName.length > maxLength) {
      branchName = branchName.substring(0, maxLength).replace(/-+$/, '');
    }

    return branchName;
  }

  async saveConfiguration() {
    const button = document.getElementById('save-settings');
    button.classList.add('loading');
    button.disabled = true;

    try {
      // Collect form data
      const newConfig = {
        organizationUrl: document.getElementById('azure-url').value.trim(),
        projectName: document.getElementById('project-name').value.trim(),
        personalAccessToken: document.getElementById('personal-token').value.trim(),
        autoSaveChangelog: document.getElementById('auto-save-changelog').checked,
        deploymentTicketUrl: document.getElementById('deployment-url').value.trim(),

        categories: this.config.categories || [],
        changelogTemplate: document.getElementById('changelog-template').value,
        includeTasks: document.getElementById('include-tasks').checked,
        groupByType: document.getElementById('group-by-type').checked,
        // Branch format settings
        branchNamingFormat: document.getElementById('branch-naming-format') ? document.getElementById('branch-naming-format').value : '{id}-{title}',
        customBranchFormat: document.getElementById('custom-branch-format') ? document.getElementById('custom-branch-format').value : '{id}-{title}',
        branchPrefix: document.getElementById('branch-prefix') ? document.getElementById('branch-prefix').value : '',
        branchCaseFormat: document.getElementById('branch-case-format') ? document.getElementById('branch-case-format').value : 'kebab',
        removeSpecialChars: document.getElementById('remove-special-chars') ? document.getElementById('remove-special-chars').checked : true,
        maxBranchLength: document.getElementById('max-branch-length') ? parseInt(document.getElementById('max-branch-length').value) || 50 : 50
      };

      const response = await chrome.runtime.sendMessage({
        action: 'updateConfig',
        config: newConfig
      });

      if (response.success) {
        this.config = newConfig;
        this.showMessage('Settings saved successfully!', 'success');
        this.clearChanged();
      } else {
        this.showMessage('Error saving settings: ' + response.error, 'error');
      }
    } catch (error) {
      this.showMessage('Error saving settings: ' + error.message, 'error');
    } finally {
      button.classList.remove('loading');
      button.disabled = false;
    }
  }

  async resetSettings() {
    if (!confirm('Are you sure you want to reset all settings to default?')) {
      return;
    }

    try {
      await chrome.storage.sync.clear();
      await chrome.storage.local.clear();

      this.config = {};
      this.stats = { changelogsGenerated: 0, itemsDeployed: 0 };

      this.populateForm();
      this.updateStats();

      this.showMessage('Settings reset to default', 'success');
      this.clearChanged();
    } catch (error) {
      this.showMessage('Error resetting settings: ' + error.message, 'error');
    }
  }

  showTokenHelp() {
    const helpText = `
To create a Personal Access Token (PAT) for Azure DevOps:

1. Go to your Azure DevOps organization
2. Click on your profile picture (top right)
3. Select "Personal Access Tokens"
4. Click "New Token"
5. Set the following scopes:
   - Work Items: Read & Write
   - Code: Read (for branch creation)
6. Copy the token and paste it here

Note: Keep your token secure and don't share it with others.
    `.trim();

    alert(helpText);
  }

  showMessage(message, type = 'success') {
    const statusElement = document.getElementById('status-message');
    statusElement.textContent = message;
    statusElement.className = `status-message ${type} show`;

    setTimeout(() => {
      statusElement.classList.remove('show');
    }, 3000);
  }

  markAsChanged() {
    const saveButton = document.getElementById('save-settings');
    saveButton.textContent = 'Save Changes *';
    saveButton.style.fontWeight = 'bold';
  }

  clearChanged() {
    const saveButton = document.getElementById('save-settings');
    saveButton.textContent = 'Save Settings';
    saveButton.style.fontWeight = '500';
  }

  updateStats() {
    document.getElementById('changelogs-generated').textContent = this.stats.changelogsGenerated || 0;
    document.getElementById('items-deployed').textContent = this.stats.itemsDeployed || 0;
  }

  validateDeploymentUrl(url) {
    const input = document.getElementById('deployment-url');
    const autoDetectBtn = document.getElementById('auto-detect-categories');

    if (!url.trim()) {
      input.style.borderColor = '';
      autoDetectBtn.disabled = true;
      return;
    }

    // Check if URL contains a work item ID
    const patterns = [
      /edit\/(\d+)/, // Standard edit URL: /_workitems/edit/12345
      /workitem=(\d+)/, // Query parameter: ?workitem=12345
      /_workitems\/(\d+)/, // Alternative format: /_workitems/12345
      /workItems\/(\d+)/ // Another format: /workItems/12345
    ];

    const hasValidId = patterns.some(pattern => pattern.test(url));

    if (hasValidId && (url.includes('visualstudio.com') || url.includes('dev.azure.com'))) {
      input.style.borderColor = '#28a745'; // Green for valid
      autoDetectBtn.disabled = false;
    } else {
      input.style.borderColor = '#ffc107'; // Yellow for warning
      autoDetectBtn.disabled = true;
    }
  }

  async updateStat(statName, increment = 1) {
    this.stats[statName] = (this.stats[statName] || 0) + increment;
    await chrome.storage.local.set({ extensionStats: this.stats });
    this.updateStats();
  }
}

// Initialize popup when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  new PopupManager();
});
