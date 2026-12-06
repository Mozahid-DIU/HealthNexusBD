# Data sources

Every dataset used by HealthNexus-Med, its licence, and how it was obtained. Raw downloads
live in `raw/` (not committed); `scripts/` rebuilds everything from scratch.

| # | Source | Licence / terms | Used for | Obtained |
|---|---|---|---|---|
| 1 | **DGDA Registered Drug Products**: Directorate General of Drug Administration (DGDA), Government of Bangladesh; curated by DGHS on the national OCL terminology server (`MoHFW / DGDA-Drugs`, the code system behind the Bangladesh Core FHIR value set *DGDA Registered Drugs*). | Government registration data, public view access. Copyright line: *"Drug registration data: DGDA, Government of Bangladesh. Curated and mapped to ICD-11 by DGHS."* | Primary drug list (brand, generic, strength, form, company, DAR number) | `scripts/fetch_dgda.py`, from `https://api.tr.ocl.dghs.gov.bd`, 2026-12-05 |
| 2 | **Medicinal Products in Bangladesh: A Dataset of Generic and Brand Names, Dosage Strengths, and Manufacturers**, Mendeley Data, v1, 2024-09-18. DOI [10.17632/zhtvkny53n.1](https://doi.org/10.17632/zhtvkny53n.1) | CC BY 4.0 | Fills gaps in the drug list (rows DGDA lacks) | Mendeley public file download, 2026-12-05 |
| 3 | **Bangla-MedER: Bangla Medical Entity Recognition Dataset**, Mendeley Data, v2, 2025-10-29. DOI [10.17632/jt4gywvwtj.2](https://doi.org/10.17632/jt4gywvwtj.2) | CC BY 4.0 | Bangla-script medicine names, for Bangla-script robustness cases | Mendeley public file download, 2026-12-05 |

**Not used:**
- **DIMS** (ITmedicus / TWgBD): proprietary, with no open download or API. Used only by hand, to check test-set answers.
- **Medex-scraped datasets** (Kaggle / Hugging Face): the licence is unclear. Not needed, because sources 1 and 2 cover the list.

**Changes made (CC BY requires saying so):**
- Veterinary products and raw materials removed.
- Generic and strength split.
- Rows merged across sources 1 and 2, with DGDA preferred.
- Whitespace normalised.

See `scripts/build_drug_list.py`.
