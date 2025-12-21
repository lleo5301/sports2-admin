/**
 * Template Engine Utility
 * Provides variable substitution for template strings using {{VARIABLE}} syntax
 */

/**
 * Renders a template string by replacing {{VARIABLE}} placeholders with values
 * @param {string} template - The template string containing {{VARIABLE}} placeholders
 * @param {Object} variables - Object containing variable names and their values
 * @param {Object} options - Optional configuration
 * @param {boolean} options.strict - If true, throws error for missing variables (default: false)
 * @param {string} options.undefinedValue - Value to use for undefined variables (default: '')
 * @returns {string} The rendered template with variables substituted
 * @throws {Error} If template is not a string or variables is not an object
 */
function render(template, variables = {}, options = {}) {
  if (typeof template !== 'string') {
    throw new Error('Template must be a string');
  }

  if (variables === null || typeof variables !== 'object' || Array.isArray(variables)) {
    throw new Error('Variables must be an object');
  }

  const { strict = false, undefinedValue = '' } = options;

  // Match all {{VARIABLE}} patterns
  const pattern = /\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g;

  return template.replace(pattern, (match, variableName) => {
    if (Object.prototype.hasOwnProperty.call(variables, variableName)) {
      const value = variables[variableName];
      // Convert value to string, handling null/undefined
      return value === null || value === undefined ? undefinedValue : String(value);
    }

    if (strict) {
      throw new Error(`Missing required variable: ${variableName}`);
    }

    return undefinedValue;
  });
}

/**
 * Renders a template file by reading it and replacing variables
 * @param {string} templatePath - Path to the template file
 * @param {Object} variables - Object containing variable names and their values
 * @param {Object} options - Optional configuration (same as render)
 * @returns {Promise<string>} The rendered template
 */
async function renderFile(templatePath, variables = {}, options = {}) {
  const fs = require('fs').promises;

  try {
    const template = await fs.readFile(templatePath, 'utf8');
    return render(template, variables, options);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`Template file not found: ${templatePath}`);
    }
    throw error;
  }
}

/**
 * Synchronously renders a template file
 * @param {string} templatePath - Path to the template file
 * @param {Object} variables - Object containing variable names and their values
 * @param {Object} options - Optional configuration (same as render)
 * @returns {string} The rendered template
 */
function renderFileSync(templatePath, variables = {}, options = {}) {
  const fs = require('fs');

  try {
    const template = fs.readFileSync(templatePath, 'utf8');
    return render(template, variables, options);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`Template file not found: ${templatePath}`);
    }
    throw error;
  }
}

/**
 * Extracts all variable names from a template string
 * @param {string} template - The template string
 * @returns {string[]} Array of unique variable names found in the template
 */
function extractVariables(template) {
  if (typeof template !== 'string') {
    throw new Error('Template must be a string');
  }

  const pattern = /\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g;
  const variables = new Set();
  let match;

  while ((match = pattern.exec(template)) !== null) {
    variables.add(match[1]);
  }

  return Array.from(variables);
}

/**
 * Validates that all required variables are present
 * @param {string} template - The template string
 * @param {Object} variables - Object containing variable names and their values
 * @returns {Object} Validation result with isValid flag and missing variables
 */
function validate(template, variables = {}) {
  const requiredVars = extractVariables(template);
  const missingVars = requiredVars.filter(
    varName => !Object.prototype.hasOwnProperty.call(variables, varName)
  );

  return {
    isValid: missingVars.length === 0,
    missing: missingVars,
    required: requiredVars
  };
}

module.exports = {
  render,
  renderFile,
  renderFileSync,
  extractVariables,
  validate
};
