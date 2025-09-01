// Service Worker for Azure DevOps Enhanced Extension
class ServiceWorker {
  constructor() {
    this.initializeListeners();
  }

  initializeListeners() {
    // Handle extension installation
    chrome.runtime.onInstalled.addListener((details) => {
      this.handleInstallation(details);
    });

    // Handle messages from content scripts
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sender, sendResponse);
      return true; // Keep message channel open for async responses
    });

    // Handle storage changes
    chrome.storage.onChanged.addListener((changes, namespace) => {
      this.handleStorageChange(changes, namespace);
    });
  }

  async handleInstallation(details) {
    if (details.reason === 'install') {
      // Set default configuration
      await this.setDefaultConfig();
    }
  }

  async setDefaultConfig() {
    const defaultConfig = {
      deploymentTicketUrl: '',
      categories: [
        'Park 1.74.2',
        'Park 1.75.0',
        'Park 1.76.0'
      ],
      personalAccessToken: '',
      organizationUrl: 'https://rexelfrance.visualstudio.com',
      projectName: 'Freshmile',
      autoSaveChangelog: true,
      branchNamingConvention: 'feature/{slug}',
      changelogTemplate: '• [{id}]({url}) | [{type}] {title}',
      includeTasks: true,
      groupByType: false,
      enabledFeatures: {
        boardCheckboxes: true,
        changelogGeneration: true,
        branchSlugGeneration: true,
        deploymentTicketManagement: true
      }
    };

    await chrome.storage.sync.set({ config: defaultConfig });
  }

  async handleMessage(request, sender, sendResponse) {
    try {
      switch (request.action) {
        case 'getConfig':
          const config = await this.getConfig();
          sendResponse({ success: true, data: config });
          break;

        case 'updateConfig':
          await this.updateConfig(request.config);
          sendResponse({ success: true });
          break;

        case 'generateChangelog':
          const changelog = await this.generateChangelog(request.tickets);
          sendResponse({ success: true, data: changelog });
          break;

        case 'generateSlug':
          const slug = await this.generateSlug(request.workItemId);
          sendResponse({ success: true, data: slug });
          break;

        case 'addToDeploymentTicket':
          await this.addToDeploymentTicket(request.workItemId || request.ticketId, request.category);
          sendResponse({ success: true });
          break;

        case 'validateToken':
          const isValid = await this.validatePersonalAccessToken(request.token);
          sendResponse({ success: true, data: isValid });
          break;

        case 'autoDetectCategories':
          const categories = await this.autoDetectCategories(request.deploymentTicketId);
          sendResponse({ success: true, data: categories });
          break;

        case 'checkDeploymentTicket':
          const exists = await this.checkWorkItemInDeployment(request.workItemId);
          sendResponse({ success: true, exists: exists });
          break;

        case 'getDeploymentTicketContent':
          const content = await this.getDeploymentTicketContent(request.deploymentUrl);
          sendResponse({ success: true, data: content });
          break;

        case 'addToDeployment':
          const result = await this.bulkAddToDeploymentTicket(request.workItemId, request.category, request.deploymentUrl);
          sendResponse(result);
          break;

        case 'ping':
          sendResponse({ success: true, message: 'pong' });
          break;

        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (error) {
      console.error('Service Worker Error:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  async getConfig() {
    const result = await chrome.storage.sync.get(['config']);
    return result.config || {};
  }

  async updateConfig(newConfig) {
    const currentConfig = await this.getConfig();
    const updatedConfig = { ...currentConfig, ...newConfig };
    await chrome.storage.sync.set({ config: updatedConfig });
  }

  async generateChangelog(tickets) {
    const config = await this.getConfig();
    let changelog = '';

    const template = config.changelogTemplate || '• [{id}]({url}) | [{type}] {title}';

    for (const ticket of tickets) {
      const ticketUrl = `${config.organizationUrl}/${config.projectName}/_workitems/edit/${ticket.id}`;
      const line = template
        .replace('{id}', ticket.id)
        .replace('{url}', ticketUrl)
        .replace('{type}', ticket.type)
        .replace('{title}', ticket.title);
        changelog += line + '\n';
    }

    // Update stats
    await this.updateStats('changelogsGenerated', 1);

    return changelog;
  }

  async generateSlug(workItemId) {
    const config = await this.getConfig();

    if (!config.personalAccessToken) {
      throw new Error('Personal Access Token not configured');
    }

    // Fetch work item details
    const workItem = await this.fetchWorkItem(workItemId, config);

    // Use the new branch format configuration
    let format = config.branchNamingFormat || '{id}-{title}';
    if (format === 'custom') {
      format = config.customBranchFormat || '{id}-{title}';
    }

    const prefix = config.branchPrefix || '';
    const caseFormat = config.branchCaseFormat || 'kebab';
    const removeSpecial = config.removeSpecialChars !== false;
    const maxLength = config.maxBranchLength || 50;

    // Get work item title
    const title = workItem.fields['System.Title'] || `work-item-${workItemId}`;
    const workItemType = workItem.fields['System.WorkItemType'] || 'feature';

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

  sanitizeSlug(title) {
    return title
      .toLowerCase()
      .replace(/[àáâãäå]/g, 'a')
      .replace(/[èéêë]/g, 'e')
      .replace(/[ìíîï]/g, 'i')
      .replace(/[òóôõö]/g, 'o')
      .replace(/[ùúûü]/g, 'u')
      .replace(/[ç]/g, 'c')
      .replace(/[ñ]/g, 'n')
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .substring(0, 50);
  }

  async addToDeploymentTicket(ticketId, category) {
    const config = await this.getConfig();

    if (!config.deploymentTicketUrl || !config.personalAccessToken) {
      throw new Error('Deployment ticket URL or PAT not configured');
    }

    // Extract deployment ticket ID from URL - support multiple URL formats
    let deploymentTicketId = null;

    // Try different patterns for Azure DevOps URLs
    const patterns = [
      /edit\/(\d+)/, // Standard edit URL: /_workitems/edit/12345
      /workitem=(\d+)/, // Query parameter: ?workitem=12345
      /_workitems\/(\d+)/, // Alternative format: /_workitems/12345
      /workItems\/(\d+)/ // Another format: /workItems/12345
    ];

    for (const pattern of patterns) {
      const match = config.deploymentTicketUrl.match(pattern);
      if (match) {
        deploymentTicketId = match[1];
        break;
      }
    }

    if (!deploymentTicketId) {
      throw new Error('Could not extract ticket ID from deployment URL. Please use a direct work item URL.');
    }

    // Fetch current deployment ticket description
    const ticketData = await this.fetchWorkItem(deploymentTicketId, config);

    // Add ticket to the appropriate category
    const updatedDescription = this.addTicketToCategory(
      ticketData.fields['System.Description'] || '',
      ticketId,
      category,
      config
    );

    // Update deployment ticket
    await this.updateWorkItem(deploymentTicketId, {
      'System.Description': updatedDescription
    }, config);

    // Update stats
    await this.updateStats('itemsDeployed', 1);
  }

  addTicketToCategory(description, ticketId, category, config) {

    const ticketUrl = `${config.organizationUrl}/${config.projectName}/_workitems/edit/${ticketId}`;
    
    // Create entry in the format: #ticketId (as a clickable link)
    const newEntry = `#${ticketId}`;
    const newEntryWithLink = `[#${ticketId}](${ticketUrl})`;


    // Try multiple patterns to find the category in description
    const categoryPatterns = [
      // HTML H1 tags (most common from auto-detection) - capture everything until next header or end
      {
        regex: new RegExp(`(<h1[^>]*>[^<]*${this.escapeRegExp(category)}[^<]*<\/h1>)([\\s\\S]*?)(?=<h[12]|<div|$)`, 'i'),
        isHtml: true
      },
      // HTML H2 tags - capture everything until next header or end  
      {
        regex: new RegExp(`(<h2[^>]*>[^<]*${this.escapeRegExp(category)}[^<]*<\/h2>)([\\s\\S]*?)(?=<h[12]|<div|$)`, 'i'),
        isHtml: true
      },
      // Markdown format (## Category) - capture markdown list items
      {
        regex: new RegExp(`(## ${this.escapeRegExp(category)}[^\\n]*\\n)((?:[•\\-*] .*\\n|.*\\[#\\d+\\].*\\n)*)`, 'i'),
        isHtml: false
      },
      // Simple text format (Category:) - capture list items
      {
        regex: new RegExp(`(${this.escapeRegExp(category)}:\\s*\\n)((?:[•\\-*] .*\\n|.*\\[#\\d+\\].*\\n)*)`, 'i'),
        isHtml: false
      }
    ];

    let match = null;
    let matchedPattern = null;

    for (const pattern of categoryPatterns) {
      match = description.match(pattern.regex);
      if (match) {
        matchedPattern = pattern;
        break;
      }
    }

    if (match && matchedPattern) {
      // Category exists, add ticket to it
      
      if (matchedPattern.isHtml) {
        // For HTML format, we need to handle it differently
        const beforeSection = description.substring(0, match.index + match[1].length);
        const existingContent = match[2] || '';
        const afterSection = description.substring(match.index + match[1].length + (match[2] || '').length);
        
        // Add as HTML list item in the Azure DevOps format with VSS mention attribute
        const linkElement = `<a href="${ticketUrl}" data-vss-mention="version:1.0">${newEntry}</a>`;
        
        let result;
        // Check if we already have an unordered list in the content
        if (existingContent.includes('<ul>')) {
          // Find the closing </ul> tag and insert before it
          const ulEndIndex = existingContent.lastIndexOf('</ul>');
          if (ulEndIndex !== -1) {
            const beforeList = existingContent.substring(0, ulEndIndex);
            const afterList = existingContent.substring(ulEndIndex);
            const listItem = `<li>${linkElement}</li>`;
            result = beforeSection + beforeList + listItem + afterList + afterSection;
          } else {
            // Malformed HTML, create new list
            const listStart = `<ul><li>${linkElement}</li></ul>`;
            result = beforeSection + existingContent + listStart + afterSection;
          }
        } else {
          // No list exists, create a new unordered list
          const listStart = `<ul><li>${linkElement}</li></ul>`;
          const separator = existingContent.trim() ? '' : ''; // No extra line breaks
          result = beforeSection + existingContent + separator + listStart + afterSection;
        }
        return result;
      } else {
        // For markdown/text format
        const beforeCategory = description.substring(0, match.index + match[1].length);
        const afterCategory = description.substring(match.index + match[1].length + match[2].length);
        const result = beforeCategory + match[2] + `• ${newEntryWithLink}\n` + afterCategory;
        return result;
      }
    } else {
      // Category doesn't exist, create it as HTML H1 (consistent with auto-detection)
      const linkElement = `<a href="${ticketUrl}" data-vss-mention="version:1.0">${newEntry}</a>`;
      const htmlEntry = `<h1>${category}</h1><ul><li>${linkElement}</li></ul>`;
      
      // Add some spacing before new category if description exists
      const separator = description.trim() ? '\n\n' : '';
      const result = description + separator + htmlEntry;
      return result;
    }
  }

  async checkWorkItemInDeployment(workItemId) {
    try {
      const config = await this.getConfig();
      
      if (!config.deploymentTicketUrl || !config.personalAccessToken) {
        console.warn(' Cannot check deployment ticket - missing config');
        return false;
      }

      // Extract deployment ticket ID from URL
      let deploymentTicketId = null;
      const patterns = [
        /edit\/(\d+)/, // Standard edit URL: /_workitems/edit/12345
        /workitem=(\d+)/, // Query parameter: ?workitem=12345
        /_workitems\/(\d+)/, // Alternative format: /_workitems/12345
        /workItems\/(\d+)/ // Another format: /workItems/12345
      ];

      for (const pattern of patterns) {
        const match = config.deploymentTicketUrl.match(pattern);
        if (match) {
          deploymentTicketId = match[1];
          break;
        }
      }

      if (!deploymentTicketId) {
        console.warn(' Could not extract deployment ticket ID from URL');
        return false;
      }

      // Fetch deployment ticket description
      const ticketData = await this.fetchWorkItem(deploymentTicketId, config);
      const description = ticketData.fields['System.Description'] || '';


      // Search for the work item in the description using multiple patterns
      const searchPatterns = [
        // HTML link with data-vss-mention: <a href="..." data-vss-mention="version:1.0">#12345</a>
        new RegExp(`<a[^>]*href="[^"]*${workItemId}[^"]*"[^>]*data-vss-mention[^>]*>#${workItemId}<\/a>`, 'i'),
        // HTML link without data-vss-mention: <a href="...">#12345</a>
        new RegExp(`<a[^>]*href="[^"]*${workItemId}[^"]*"[^>]*>#${workItemId}<\/a>`, 'i'),
        // Simple link format: [#12345](url)
        new RegExp(`\\[#${workItemId}\\]\\([^)]*${workItemId}[^)]*\\)`, 'i'),
        // Text mention: #12345
        new RegExp(`#${workItemId}(?![\\d])`, 'i'),
        // Legacy format: [12345](url)
        new RegExp(`\\[${workItemId}\\]\\([^)]*${workItemId}[^)]*\\)`, 'i')
      ];

      for (const pattern of searchPatterns) {
        if (pattern.test(description)) {
          return true;
        }
      }

      return false;
    } catch (error) {
      console.error('Error checking work item in deployment:', error);
      return false;
    }
  }

  escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  async autoDetectCategories(deploymentTicketId) {
    const config = await this.getConfig();

    if (!config.personalAccessToken) {
      throw new Error('Personal Access Token not configured');
    }

    const workItem = await this.fetchWorkItem(deploymentTicketId, config);
    const description = workItem.fields['System.Description'] || '';

    // Extract categories from HTML description
    const categories = [];

    // Enhanced regex to handle h1 tags with nested spans and HTML entities
    const h1Patterns = [
      /<h1[^>]*>([^<]+)<\/h1>/gi, // Simple h1 content
      /<h1[^>]*><span[^>]*>([^<]+)<\/span>[^<]*<\/h1>/gi, // h1 with span inside
      /<h1[^>]*>(?:<[^>]+>)*([^<]+)(?:<\/[^>]+>)*<\/h1>/gi // h1 with any nested tags
    ];

    for (const regex of h1Patterns) {
      let match;
      while ((match = regex.exec(description)) !== null) {
        let category = match[1];

        // Clean up the category text
        category = category
          .replace(/&nbsp;/g, ' ') // Replace HTML non-breaking spaces
          .replace(/&amp;/g, '&') // Replace HTML ampersands
          .replace(/&lt;/g, '<') // Replace HTML less than
          .replace(/&gt;/g, '>') // Replace HTML greater than
          .replace(/&quot;/g, '"') // Replace HTML quotes
          .replace(/&#(\d+);/g, (match, num) => String.fromCharCode(num)) // Replace numeric entities
          .trim(); // Remove leading/trailing whitespace

        if (category && category.length > 0 && !categories.includes(category)) {
          categories.push(category);
        }
      }
    }

    // If no HTML h1 found, try Markdown headers (## format)
    if (categories.length === 0) {
      const markdownRegex = /##\s*([^#\n]+)/g;
      let match;
      while ((match = markdownRegex.exec(description)) !== null) {
        const category = match[1].trim();
        if (category && !categories.includes(category)) {
          categories.push(category);
        }
      }
    }

    // If still no categories, try simple text patterns (fallback)
    if (categories.length === 0) {
      const textPatterns = [
        /^(.+)\s*:\s*$/gm, // Lines ending with colon
        /^\*\*(.+)\*\*$/gm, // Bold text in markdown
        /^(.+)\s+(?:\d+\.\d+\.\d+|\d+\.\d+)/gm // Version patterns
      ];

      for (const pattern of textPatterns) {
        let match;
        while ((match = pattern.exec(description)) !== null) {
          const category = match[1].trim();
          if (category && category.length > 2 && !categories.includes(category)) {
            categories.push(category);
          }
        }
      }
    }

    // Filter and clean final results
    return categories.filter(cat =>
      cat.length > 0 &&
      !cat.match(/^https?:\/\//) && // Exclude URLs
      !cat.match(/^\d+$/) && // Exclude pure numbers
      !cat.match(/^[^a-zA-Z]*$/) && // Exclude categories with no letters
      cat.length < 100 // Reasonable length limit
    ).map(cat => cat.trim());
  }

  async fetchWorkItem(id, config) {
    const response = await fetch(
      `${config.organizationUrl}/${config.projectName}/_apis/wit/workitems/${id}?api-version=7.1`,
      {
        headers: {
          'Authorization': `Basic ${btoa(':' + config.personalAccessToken)}`,
          'Content-Type': 'application/json'
        }
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch work item: ${response.statusText}`);
    }

    return await response.json();
  }

  async updateWorkItem(id, fields, config) {
    const patchDocument = Object.entries(fields).map(([field, value]) => ({
      op: 'replace',
      path: `/fields/${field}`,
      value: value
    }));

    const response = await fetch(
      `${config.organizationUrl}/${config.projectName}/_apis/wit/workitems/${id}?api-version=7.1`,
      {
        method: 'PATCH',
        headers: {
          'Authorization': `Basic ${btoa(':' + config.personalAccessToken)}`,
          'Content-Type': 'application/json-patch+json'
        },
        body: JSON.stringify(patchDocument)
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to update work item: ${response.statusText}`);
    }

    return await response.json();
  }

  async validatePersonalAccessToken(token) {
    try {
      const config = await this.getConfig();
      const response = await fetch(
        `${config.organizationUrl}/_apis/projects?api-version=7.1`,
        {
          headers: {
            'Authorization': `Basic ${btoa(':' + token)}`,
            'Content-Type': 'application/json'
          }
        }
      );

      return response.ok;
    } catch (error) {
      return false;
    }
  }

  async updateStats(statName, increment = 1) {
    try {
      const result = await chrome.storage.local.get(['extensionStats']);
      const stats = result.extensionStats || {};
      stats[statName] = (stats[statName] || 0) + increment;
      await chrome.storage.local.set({ extensionStats: stats });
    } catch (error) {
      console.error('Error updating stats:', error);
    }
  }

  handleStorageChange(changes, namespace) {
    // Notify content scripts of configuration changes
    if (changes.config && namespace === 'sync') {
      chrome.tabs.query({
        url: ['https://*.visualstudio.com/*', 'https://*.dev.azure.com/*']
      }, (tabs) => {
        tabs.forEach(tab => {
          chrome.tabs.sendMessage(tab.id, {
            action: 'configUpdated',
            config: changes.config.newValue
          });
        });
      });
    }
  }

  async getDeploymentTicketContent(deploymentUrl) {
    try {
      const config = await this.getConfig();
      if (!config.personalAccessToken) {
        throw new Error('Personal access token is required');
      }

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
        throw new Error('Could not extract ticket ID from deployment URL. Please use a direct work item URL.');
      }
      const apiUrl = `${config.organizationUrl}/${config.projectName}/_apis/wit/workitems/${ticketId}?$expand=all&api-version=7.1`;

      const response = await fetch(apiUrl, {
        headers: {
          'Authorization': 'Basic ' + btoa(':' + config.personalAccessToken),
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`API request failed: ${response.status}`);
      }

      const data = await response.json();
      
      // Return the description content for parsing
      return data.fields['System.Description'] || '';

    } catch (error) {
      console.error('Error getting deployment ticket content:', error);
      throw error;
    }
  }

  async bulkAddToDeploymentTicket(workItemId, category, deploymentUrl) {
    try {
      const config = await this.getConfig();
      if (!config.personalAccessToken) {
        throw new Error('Personal access token is required');
      }

      // First, get the current deployment ticket content
      const currentDescription = await this.getDeploymentTicketContent(deploymentUrl);
      
      // Get work item details
      const workItemDetails = await this.getWorkItemDetails(workItemId);
      if (!workItemDetails) {
        throw new Error('Could not fetch work item details');
      }

      // Update the description with the new work item
      const updatedDescription = this.addTicketToCategory(
        currentDescription,
        workItemId,
        category,
        config,
        workItemDetails
      );

      // Update the deployment ticket - extract ticket ID using same logic
      let updateTicketId = null;
      const patterns = [
        /edit\/(\d+)/, // Standard edit URL: /_workitems/edit/12345
        /workitem=(\d+)/, // Query parameter: ?workitem=12345
        /_workitems\/(\d+)/, // Alternative format: /_workitems/12345
        /workItems\/(\d+)/ // Another format: /workItems/12345
      ];

      for (const pattern of patterns) {
        const match = deploymentUrl.match(pattern);
        if (match) {
          updateTicketId = match[1];
          break;
        }
      }

      if (!updateTicketId) {
        throw new Error('Could not extract ticket ID from deployment URL for update.');
      }
      const updateUrl = `${config.organizationUrl}/${config.projectName}/_apis/wit/workitems/${updateTicketId}?api-version=7.1`;

      const updatePayload = [{
        op: 'replace',
        path: '/fields/System.Description',
        value: updatedDescription
      }];

      const response = await fetch(updateUrl, {
        method: 'PATCH',
        headers: {
          'Authorization': 'Basic ' + btoa(':' + config.personalAccessToken),
          'Content-Type': 'application/json-patch+json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(updatePayload)
      });

      if (!response.ok) {
        throw new Error(`Failed to update deployment ticket: ${response.status}`);
      }

      // Update stats
      await this.updateStats('itemsDeployed', 1);

      return { success: true, message: 'Work item added to deployment ticket' };

    } catch (error) {
      console.error('Error adding to deployment ticket:', error);
      return { success: false, error: error.message };
    }
  }

  async getWorkItemDetails(workItemId) {
    try {
      const config = await this.getConfig();
      const apiUrl = `${config.organizationUrl}/${config.projectName}/_apis/wit/workitems/${workItemId}?api-version=7.1`;

      const response = await fetch(apiUrl, {
        headers: {
          'Authorization': 'Basic ' + btoa(':' + config.personalAccessToken),
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`API request failed: ${response.status}`);
      }

      const data = await response.json();
      return {
        id: workItemId,
        title: data.fields['System.Title'] || '',
        type: data.fields['System.WorkItemType'] || '',
        url: `${config.organizationUrl}/${config.projectName}/_workitems/edit/${workItemId}`
      };

    } catch (error) {
      console.error('Error getting work item details:', error);
      return null;
    }
  }
}

// Initialize service worker
new ServiceWorker();
