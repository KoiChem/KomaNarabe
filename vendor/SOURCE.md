# SheetJS CE (local Excel import)

- Vendor: SheetJS Community Edition 0.20.3
- Official distribution: https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
- Official installation documentation: https://docs.sheetjs.com/docs/getting-started/installation/standalone/
- From the official tarball, unmodified `package/dist/xlsx.mini.min.js` and `package/LICENSE`.
- Tarball SHA-256: `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`.
- Mini bundle SHA-256: `0cb353f830d7288385492c83d277b058ddeac664ca51cf1393aa1fd3e2b70939`.
- License: Apache 2.0. See LICENSE-SheetJS.txt.
- Known advisory references checked: https://github.com/advisories/GHSA-5pgg-2g8v-p4x9 and https://github.com/advisories/GHSA-4r6h-8v6p-xvw6; 0.20.3 is newer than their fixed versions.
- Runtime loads this local bundle only on .xlsx import, inside a bounded worker. Input ZIP metadata, decoded size and standard package fields are checked; formula-bearing required input cells are refused. Workbook data is not uploaded or evaluated. These checks are not a guarantee against arbitrary parser defects.
