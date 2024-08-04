set -e

# Clean
rm -rf node_modules
rm -rf ../../libs/prisma/node_modules

# Install
npm ci

# Generate Prisma
npx prisma generate

echo "Script completed successfully."