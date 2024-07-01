export class CreateRoleDto {
  roleName: string
  description?: string | null
  createAt?: Date | string;
  updateAt?: Date | string;
}
