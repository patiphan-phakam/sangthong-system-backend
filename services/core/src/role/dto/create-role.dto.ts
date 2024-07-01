export class CreateRoleDto {
  name: string;
  roleName: string;
  description?: string | null;
  createAt?: Date | string;
  updateAt?: Date | string;
}
