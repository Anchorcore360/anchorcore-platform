import { allowedOriginsFor } from './origins.mjs';
// Never treats a staged ZIP or an approved supplier alone as permission to publish.
// The durable publication row must separately record verified playback/reporting.
export const learnerGovernance=repo=>async packageId=>{
 const pkg=await repo.getPackage(packageId);
 if(!pkg||!pkg.supplier_id)return null;
 const supplier=await repo.getSupplier(pkg.supplier_id);
 return {sha256:pkg.sha256,supplier_id:pkg.supplier_id,archived:pkg.archived===true,
  licence_confirmed:supplier?.licensing_confirmed===true,
  data_sharing_reviewed:supplier?.data_sharing_reviewed===true,
  supplier_approved:supplier?.status==='approved',
  supplier_suspended:!supplier||supplier.status==='suspended',
  allowed_origins:allowedOriginsFor({supplier,origins:await repo.listOrigins(pkg.supplier_id)})};
};

