/** Delivery sources were named after classifier models; store the contract names instead. */
export const neutralSourceMigration = `
UPDATE answer_deliveries
SET delivery=json_set(delivery,'$.source',CASE json_extract(delivery,'$.source') WHEN 'ruri' THEN 'scored' ELSE 'system-one' END)
WHERE json_extract(delivery,'$.source') IN ('laya','ruri');
`;
