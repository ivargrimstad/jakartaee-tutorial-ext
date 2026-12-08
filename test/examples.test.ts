import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { browseUrl, buildCatalog, isCatalog } from '../src/examples.ts';

test('buildCatalog groups Maven projects by category', () => {
  const catalog = buildCatalog([
    'pom.xml',
    'tutorial/pom.xml',
    'tutorial/cdi/pom.xml',
    'tutorial/cdi/simplegreeting/pom.xml',
    'tutorial/cdi/billpayment/pom.xml',
    'tutorial/cdi/billpayment/src/main/webapp/index.xhtml',
    'tutorial/ejb/cart/pom.xml',
    'tutorial/ejb/cart/cart-ejb/pom.xml',
    'tutorial/web/pom.xml',
    'tutorial/web/faces/pom.xml',
    'tutorial/web/faces/hello-faces/pom.xml',
    'tutorial/archetypes/jaxrs-service-archetype/pom.xml',
    'tutorial/my-new-area/sample/pom.xml',
    'focused/rest/get/pom.xml',
  ]);
  assert.deepEqual(catalog, [
    {
      title: 'Jakarta Contexts and Dependency Injection',
      path: 'tutorial/cdi',
      examples: [
        { name: 'billpayment', path: 'tutorial/cdi/billpayment' },
        { name: 'simplegreeting', path: 'tutorial/cdi/simplegreeting' },
      ],
    },
    { title: 'Jakarta Enterprise Beans', path: 'tutorial/ejb', examples: [{ name: 'cart', path: 'tutorial/ejb/cart' }] },
    {
      title: 'Jakarta Faces',
      path: 'tutorial/web/faces',
      examples: [{ name: 'hello-faces', path: 'tutorial/web/faces/hello-faces' }],
    },
    { title: 'My New Area', path: 'tutorial/my-new-area', examples: [{ name: 'sample', path: 'tutorial/my-new-area/sample' }] },
  ]);
});

test('browseUrl links to a folder on GitHub', () => {
  assert.equal(
    browseUrl('https://github.com/eclipse-ee4j/jakartaee-examples.git', 'main', 'tutorial/cdi/simplegreeting'),
    'https://github.com/eclipse-ee4j/jakartaee-examples/tree/main/tutorial/cdi/simplegreeting',
  );
});

test('the bundled examples catalog is valid', async () => {
  const catalog = JSON.parse(await readFile(new URL('../resources/examples.json', import.meta.url), 'utf8'));
  assert.ok(isCatalog(catalog));
  assert.ok(catalog.categories.length > 5);
  for (const category of catalog.categories) {
    assert.ok(category.examples.length > 0, category.path);
  }
});
