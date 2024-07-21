.PHONY: default install clean build-libs build

default:
	make clean
	make install
	make build-libs

clean:
	rm -rf node_modules
	rm -rf ../../libs/prisma/node_modules

install:
	yarn install --frozen-lock

build:
	yarn build

build-libs:
	# prisma
	yarn generate