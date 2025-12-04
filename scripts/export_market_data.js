#!/usr/bin/env node
/**
 * Export all market data to a single CSV file
 * Combines all market CSV files from logs/market_data/ into one comprehensive export
 * 
 * Usage:
 *   node scripts/export_market_data.js                    # Export all data
 *   node scripts/export_market_data.js 2025-12-01         # Export from specific date
 *   node scripts/export_market_data.js 2025-12-01 2025-12-02  # Export date range
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const marketDataDir = path.join(__dirname, '../logs/market_data');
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
 * Get all CSV files from market_data directory (organized by date folders)
 */
function getAllMarketCSVFiles() {
  if (!fs.existsSync(marketDataDir)) {
    return [];
  }
  
  const files = [];
  const dateDirs = fs.readdirSync(marketDataDir, { withFileTypes: true })
    .filter(dirent => dirent.isDirectory())
    .map(dirent => dirent.name)
    .sort();
  
  for (const dateDir of dateDirs) {
    const datePath = path.join(marketDataDir, dateDir);
    const csvFiles = fs.readdirSync(datePath)
      .filter(f => f.endsWith('.csv') && !f.includes('orderbooks'))
      .map(f => ({
        filename: f,
        filepath: path.join(datePath, f),
        date: dateDir,
        marketSlug: f.replace('.csv', '')
      }));
    
    files.push(...csvFiles);
  }
  
  return files;
}

/**
 * Read CSV file and return header and rows
 */
function readCSVFile(filepath) {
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
 * Filter files by date range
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
 * Export all market data to a single CSV
 */
function exportMarketData(startDate = null, endDate = null, outputFilename = null) {
  return new Promise((resolve, reject) => {
    ensureExportDirectory();
    
    const allFiles = getAllMarketCSVFiles();
    
    if (allFiles.length === 0) {
      console.log('❌ No CSV files found in logs/market_data/');
      resolve(null);
      return;
    }
    
    console.log(`📊 Found ${allFiles.length} market data CSV files`);
    
    // Filter by date range if specified
    const filteredFiles = filterByDateRange(allFiles, startDate, endDate);
    
    if (filteredFiles.length === 0) {
      console.log('❌ No files match the specified date range');
      resolve(null);
      return;
    }
    
    console.log(`📅 Filtered to ${filteredFiles.length} files in date range`);
    
    // Determine output filename
    if (!outputFilename) {
      const today = new Date().toISOString().split('T')[0];
      if (startDate && endDate) {
        outputFilename = `all_market_data_${startDate}_to_${endDate}_${today}.csv`;
      } else if (startDate) {
        outputFilename = `all_market_data_from_${startDate}_${today}.csv`;
      } else {
        outputFilename = `all_market_data_${today}.csv`;
      }
    }
    
    const outputPath = path.join(exportDir, outputFilename);
    
    console.log(`\n🔄 Combining files...`);
    
    let header = null;
    let totalRows = 0;
    let processedFiles = 0;
    
    // Use write stream for large files
    const writeStream = fs.createWriteStream(outputPath);
    
    // Handle stream errors
    writeStream.on('error', (error) => {
      reject(error);
    });
    
    // Handle stream finish
    writeStream.on('finish', () => {
      console.log(`\n\n✅ Export complete!`);
      console.log(`   Files processed: ${processedFiles}`);
      console.log(`   Total rows: ${totalRows.toLocaleString()}`);
      console.log(`   Output file: ${outputPath}`);
      
      // Get file size
      try {
        const stats = fs.statSync(outputPath);
        const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);
        console.log(`   File size: ${fileSizeMB} MB`);
      } catch (error) {
        console.log(`   (File size calculation skipped)`);
      }
      
      resolve(outputPath);
    });
    
    // Process files synchronously to avoid overwhelming the stream
    (async function writeFiles() {
      for (const file of filteredFiles) {
        const { header: fileHeader, rows } = readCSVFile(file.filepath);
        
        if (!fileHeader) {
          continue; // Skip empty files
        }
        
        // Use first file's header (assuming all have same structure)
        if (!header) {
          header = fileHeader;
          if (!writeStream.write(header + '\n')) {
            await new Promise(resolve => writeStream.once('drain', resolve));
          }
        }
        
        // Write all rows
        for (const row of rows) {
          if (!writeStream.write(row + '\n')) {
            await new Promise(resolve => writeStream.once('drain', resolve));
          }
          totalRows++;
        }
        
        processedFiles++;
        if (processedFiles % 5 === 0) {
          process.stdout.write(`\r   Processed ${processedFiles}/${filteredFiles.length} files (${totalRows} rows)...`);
        }
      }
      
      writeStream.end();
    })();
  });
}

/**
 * Prompt user for export options
 */
function promptExportOptions() {
  const args = process.argv.slice(2);
  
  // If arguments provided, use them
  if (args.length > 0) {
    const startDate = args[0] || null;
    const endDate = args[1] || null;
    exportMarketData(startDate, endDate)
      .then(() => process.exit(0))
      .catch((error) => {
        console.error('Export failed:', error);
        process.exit(1);
      });
    return;
  }
  
  // Otherwise, prompt interactively
  console.log('📊 Market Data Export Tool');
  console.log('==========================\n');
  
  rl.question('Export all data? (y/n): ', (answer) => {
    if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
      exportMarketData()
        .then(() => {
          rl.close();
          process.exit(0);
        })
        .catch((error) => {
          console.error('Export failed:', error);
          rl.close();
          process.exit(1);
        });
    } else {
      rl.question('Enter start date (YYYY-MM-DD) or press Enter for all: ', (startDate) => {
        if (!startDate || startDate.trim() === '') {
          exportMarketData()
            .then(() => {
              rl.close();
              process.exit(0);
            })
            .catch((error) => {
              console.error('Export failed:', error);
              rl.close();
              process.exit(1);
            });
        } else {
          rl.question('Enter end date (YYYY-MM-DD) or press Enter for from start date onwards: ', (endDate) => {
            exportMarketData(
              startDate.trim() || null,
              endDate.trim() || null
            )
              .then(() => {
                rl.close();
                process.exit(0);
              })
              .catch((error) => {
                console.error('Export failed:', error);
                rl.close();
                process.exit(1);
              });
          });
        }
      });
    }
  });
}

// Run if called directly
if (require.main === module) {
  promptExportOptions();
}

module.exports = { exportMarketData };

