export class CreateRoleDto {
  name: string;
  description?: string | null;
  createAt?: Date | string;
  updateAt?: Date | string;
}
