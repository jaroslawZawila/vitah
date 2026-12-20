// Ventas › Clientes' addresses.

export const CUSTOMERS_HREF = "/dashboard/ventas/clientes";
export const newCustomerHref = () => `${CUSTOMERS_HREF}/nuevo`;
export const customerHref = (id: string) => `${CUSTOMERS_HREF}/${id}`;
export const editCustomerHref = (id: string) =>
  `${CUSTOMERS_HREF}/${id}/editar`;
