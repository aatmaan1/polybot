#!/usr/bin/env node
/**
 * Export all recommendation data to a single CSV file
 * Combines all daily CSV files into one comprehensive export
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const logDir = path.join(__dirname, '../logs/recommendations');
const exportDir = path.join(__dirname, '../logs/exports');

/**
 * Ensure export directory exists
 */
function ensureExportDirectory() {
  if (!fs.existsSync(exportDir)) {
    fs.mkdirSync(exportDir, { recursive: true });
  }
}

/**
 * Get all CSV files sorted by date
 */
function getAllCSVFiles() {
  if (!fs.existsSync(logDir)) {
    return [];
  }
  
  const files = fs.readdirSync(logDir)
    .filter(f => f.startsWith('recommendations_') && f.endsWith('.csv'))
    .sort();
  
  return files.map(f => ({
    filename: f,
    filepath: path.join(logDir, f),
    date: f.replace('recommendations_', '').replace('.csv', '')
  }));
}

/**
 * Read CSV file and return rows (excluding header)
 */
function readCSVRows(filepath) {
  try {
    const content = fs.readFileSync(filepath, 'utf-8');
    const lines = content.trim().split('\n');
    
    if (lines.length === 0) {
      return { header: null, rows: [] };
    }
    
    const header = lines[0];
    const rows = lines.slice(1).filter(line => line.trim().length > 0);
    
    return { header, rows };
  } catch (error) {
    console.error(`Error reading ${filepath}:`, error.message);
    return { header: null, rows: [] };
  }
}

/**
 * Filter rows by date range
 */
function filterByDateRange(files, startDate, endDate) {
  if (!startDate && !endDate) {
    return files;
  }
  
  return files.filter(file => {
    const fileDate = file.date;
    
    if (startDate && fileDate < startDate) {
      return false;
    }
    if (endDate && fileDate > endDate) {
      return false;
    }
    
    return true;
  });
}

/**
 * Export all recommendations to a single CSV
 */
function exportRecommendations(startDate = null, endDate = null, outputFilename = null) {
  ensureExportDirectory();
  
  const allFiles = getAllCSVFiles();
  
  if (allFiles.length === 0) {
    console.log('❌ No CSV files found in logs/recommendations/');
    return null;
  }
  
  // Filter by date range if provided
  const filteredFiles = filterByDateRange(allFiles, startDate, endDate);
  
  if (filteredFiles.length === 0) {
    console.log(`❌ No files found in date range ${startDate || 'all'} to ${endDate || 'all'}`);
    return null;
  }
  
  console.log(`\n📊 Found ${filteredFiles.length} CSV file(s) to export`);
  
  // Read first file to get header
  const firstFile = readCSVRows(filteredFiles[0].filepath);
  if (!firstFile.header) {
    console.log('❌ Could not read header from first file');
    return null;
  }
  
  // Collect all rows
  let totalRows = 0;
  const allRows = [];
  
  for (const file of filteredFiles) {
    const { rows } = readCSVRows(file.filepath);
    allRows.push(...rows);
    totalRows += rows.length;
    console.log(`  ✓ ${file.filename}: ${rows.length} rows`);
  }
  
  // Generate output filename if not provided
  if (!outputFilename) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
    const dateRange = startDate && endDate 
      ? `_${startDate}_to_${endDate}`
      : startDate 
      ? `_from_${startDate}`
      : endDate
      ? `_to_${endDate}`
      : '';
    outputFilename = `all_recommendations${dateRange}_${timestamp}.csv`;
  }
  
  const outputPath = path.join(exportDir, outputFilename);
  
  // Write combined CSV
  const csvContent = firstFile.header + '\n' + allRows.join('\n') + '\n';
  fs.writeFileSync(outputPath, csvContent, 'utf-8');
  
  console.log(`\n✅ Successfully exported ${totalRows} recommendations`);
  console.log(`📁 Output file: ${outputPath}`);
  console.log(`\n💡 You can now download this file or open it in Excel/Google Sheets`);
  
  return outputPath;
}

/**
 * Prompt user for export options
 */
function promptExportOptions() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  EXPORT ALL RECOMMENDATIONS TO CSV');
  console.log('═══════════════════════════════════════════════════════════════════════\n');
  
  rl.question('Export all data? (y/n, or enter date range YYYY-MM-DD YYYY-MM-DD): ', (answer) => {
    if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes' || answer.trim() === '') {
      // Export all
      const outputPath = exportRecommendations();
      if (outputPath) {
        console.log(`\n📥 File ready for download: ${outputPath}`);
      }
      rl.close();
    } else if (answer.toLowerCase() === 'n' || answer.toLowerCase() === 'no') {
      rl.close();
    } else {
      // Try to parse as date range
      const parts = answer.trim().split(' ');
      if (parts.length >= 2) {
        const startDate = parts[0];
        const endDate = parts[1];
        const outputPath = exportRecommendations(startDate, endDate);
        if (outputPath) {
          console.log(`\n📥 File ready for download: ${outputPath}`);
        }
        rl.close();
      } else {
        // Ask for specific date range
        rl.question('Enter start date (YYYY-MM-DD) or press Enter for all time: ', (startDate) => {
          rl.question('Enter end date (YYYY-MM-DD) or press Enter for today: ', (endDate) => {
            const outputPath = exportRecommendations(startDate.trim() || null, endDate.trim() || null);
            if (outputPath) {
              console.log(`\n📥 File ready for download: ${outputPath}`);
            }
            rl.close();
          });
        });
      }
    }
  });
}

// Handle export from command line
if (require.main === module) {
  const args = process.argv.slice(2);
  
  if (args.length >= 2) {
    // Command line arguments provided (startDate endDate)
    exportRecommendations(args[0], args[1]);
  } else if (args.length === 1) {
    // Single date provided (start date)
    exportRecommendations(args[0], null);
  } else {
    // Interactive mode
    promptExportOptions();
  }
}

module.exports = { exportRecommendations };
