'use strict';

const fs = require('fs');
const path = require('path');

async function main() {
    const testsDir = __dirname;
    const files = fs.readdirSync(testsDir)
        .filter(f => f.endsWith('.test.js'))
        .sort();

    let totalFailures = 0;
    for (const file of files) {
        const mod = require(path.join(testsDir, file));
        if (typeof mod === 'function') {
            const res = await mod();
            if (res && res.failed > 0) {
                totalFailures += res.failed;
            }
        }
    }

    if (totalFailures > 0) {
        console.error(`\n[TEST RUN FAILED] ${totalFailures} test(s) failed.`);
        process.exit(1);
    }
    console.log(`\n[TEST RUN PASSED] All ${files.length} modular test suites succeeded.`);
    process.exit(0);
}

main().catch((err) => {
    console.error('[TEST RUNNER ERROR]', err);
    process.exit(1);
});
